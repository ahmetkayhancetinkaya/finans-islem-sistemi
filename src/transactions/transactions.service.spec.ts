import {
  AccountStatus,
  Currency,
  EntryDirection,
  LedgerEntry,
  Prisma,
  Transaction,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { BusinessException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { REFERENCE_NO_REGEX } from './domain/reference-number';
import { IdempotencyService } from './idempotency/idempotency.service';
import { MoneyMovementService } from './movement/money-movement.service';
import { TransactionRecordService } from './records/transaction-record.service';
import { TransactionsService } from './transactions.service';

// Gerçek UUID formatında sabit id'ler; sıralama testinde "A" < "B" olacak şekilde.
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

interface FakeAccount {
  balance: string;
  status: AccountStatus;
  currency: Currency;
}

/**
 * Bellekte çalışan küçük bir sahte veritabanı. Gerçek PostgreSQL davranışının
 * (kilitleme, CHECK kısıtları) testi integration testlerinde yapılacak; burada
 * servisin doğru adımları doğru sırayla attığını doğruluyoruz.
 */
function createFakeDb(accounts: Record<string, FakeAccount>) {
  const state = structuredClone(accounts);
  const transactions = new Map<string, Transaction>();
  let ledger: LedgerEntry[] = [];
  const lockOrder: string[] = [];
  let seq = 0;

  const withEntries = (tx: Transaction) => ({
    ...tx,
    ledgerEntries: ledger.filter((e) => e.transactionId === tx.id),
  });

  const dbTx = {
    // Tek sorguda kilit: WHERE id = ANY(ids) ORDER BY id FOR NO KEY UPDATE (bulunanlar sırayla döner)
    $queryRaw: jest.fn((_sql: TemplateStringsArray, ids: string[]) => {
      lockOrder.push(...ids);
      return Promise.resolve(
        ids
          .filter((id) => state[id])
          .map((id) => ({
            id,
            balance: new Prisma.Decimal(state[id].balance),
            status: state[id].status,
            currency: state[id].currency,
          })),
      );
    }),
    account: {
      update: jest.fn(({ where, data }) => {
        state[where.id].balance = new Prisma.Decimal(data.balance).toFixed(4);
        return Promise.resolve({});
      }),
    },
    ledgerEntry: {
      createMany: jest.fn(({ data }: { data: Prisma.LedgerEntryCreateManyInput[] }) => {
        ledger = ledger.concat(
          data.map((d) => ({
            id: `le-${++seq}`,
            transactionId: d.transactionId,
            accountId: d.accountId,
            direction: d.direction,
            amount: new Prisma.Decimal(d.amount as Prisma.Decimal),
            balanceAfter: new Prisma.Decimal(d.balanceAfter as Prisma.Decimal),
            createdAt: new Date(),
          })),
        );
        return Promise.resolve({ count: data.length });
      }),
    },
    transaction: {
      update: jest.fn(({ where, data }) => {
        const updated = { ...transactions.get(where.id)!, ...data };
        transactions.set(where.id, updated);
        return Promise.resolve(withEntries(updated));
      }),
    },
  };

  const prisma = {
    account: {
      findMany: jest.fn(({ where }) =>
        Promise.resolve(
          (where.id.in as string[])
            .filter((id) => state[id])
            .map((id) => ({ id, currency: state[id].currency })),
        ),
      ),
      // IBAN ile hedef hesap çözümleme: testte hesap numarası "IBAN-<id>" biçiminde
      findUnique: jest.fn(({ where }) => {
        const id = String(where.accountNumber).replace('IBAN-', '');
        return Promise.resolve(state[id] ? { id } : null);
      }),
    },
    transaction: {
      findUnique: jest.fn(({ where }) => {
        const found = [...transactions.values()].find((t) => t.id === where.id);
        return Promise.resolve(found ? withEntries(found) : null);
      }),
      // Idempotency araması: anahtar kullanıcı başınadır
      findFirst: jest.fn(({ where }) => {
        const found = [...transactions.values()].find(
          (t) =>
            t.idempotencyKey === where.idempotencyKey &&
            t.initiatedByUserId === where.initiatedByUserId,
        );
        return Promise.resolve(found ? withEntries(found) : null);
      }),
      create: jest.fn(({ data }) => {
        const row: Transaction = {
          id: `tx-${++seq}`,
          referenceNo: data.referenceNo,
          type: data.type,
          status: TransactionStatus.PENDING,
          amount: new Prisma.Decimal(data.amount),
          currency: data.currency,
          sourceAccountId: data.sourceAccountId ?? null,
          targetAccountId: data.targetAccountId ?? null,
          description: data.description ?? null,
          failureCode: null,
          failureReason: null,
          idempotencyKey: data.idempotencyKey ?? null,
          initiatedByUserId: data.initiatedByUserId ?? null,
          createdAt: new Date(),
          completedAt: null,
        };
        transactions.set(row.id, row);
        return Promise.resolve(row);
      }),
      update: jest.fn(({ where, data }) => {
        const updated = { ...transactions.get(where.id)!, ...data };
        transactions.set(where.id, updated);
        return Promise.resolve(updated);
      }),
    },
    // Gerçek Prisma gibi: callback hata fırlatırsa içindeki değişiklikler geri alınır.
    $transaction: jest.fn(async (fn: (tx: typeof dbTx) => Promise<unknown>) => {
      const snapshot = { state: structuredClone(state), ledger: [...ledger] };
      try {
        return await fn(dbTx);
      } catch (e) {
        Object.keys(state).forEach((k) => (state[k] = snapshot.state[k]));
        ledger = snapshot.ledger;
        throw e;
      }
    }),
  };

  return {
    prisma,
    dbTx,
    balance: (id: string) => new Prisma.Decimal(state[id].balance).toFixed(2),
    allTransactions: () => [...transactions.values()],
    ledger: () => ledger,
    lockOrder,
  };
}

const active = (balance: string, currency: Currency = Currency.TRY): FakeAccount => ({
  balance,
  status: AccountStatus.ACTIVE,
  currency,
});

describe('TransactionsService', () => {
  const build = (accounts: Record<string, FakeAccount>) => {
    const db = createFakeDb(accounts);
    const prisma = db.prisma as unknown as PrismaService;
    const service = new TransactionsService(
      prisma,
      new IdempotencyService(prisma),
      new MoneyMovementService(),
      new TransactionRecordService(prisma),
    );
    return { db, service };
  };

  describe('deposit', () => {
    it('bakiyeyi artırır, CREDIT hareketi yazar ve işlemi SUCCESS yapar', async () => {
      const { db, service } = build({ [A]: active('100.00') });

      const { transaction, replayed } = await service.deposit({ accountId: A, amount: '50.25' });

      expect(replayed).toBe(false);
      expect(transaction.status).toBe(TransactionStatus.SUCCESS);
      expect(transaction.type).toBe(TransactionType.DEPOSIT);
      expect(transaction.referenceNo).toMatch(REFERENCE_NO_REGEX);
      expect(transaction.amount).toBe('50.25');
      expect(transaction.completedAt).toBeInstanceOf(Date);
      expect(transaction.entries).toEqual([
        expect.objectContaining({
          accountId: A,
          direction: EntryDirection.CREDIT,
          balanceAfter: '150.25',
        }),
      ]);
      expect(db.balance(A)).toBe('150.25');
    });

    it('pasif hesaba yüklemeyi FAILED olarak kaydeder, bakiyeye dokunmaz', async () => {
      const { db, service } = build({
        [A]: { ...active('100.00'), status: AccountStatus.PASSIVE },
      });

      const error = await service.deposit({ accountId: A, amount: '10' }).catch((e) => e);

      expect(error).toBeInstanceOf(BusinessException);
      expect(error.code).toBe(ErrorCode.ACCOUNT_INACTIVE);
      expect(db.balance(A)).toBe('100.00');
      expect(db.allTransactions()[0]).toMatchObject({
        status: TransactionStatus.FAILED,
        failureCode: ErrorCode.ACCOUNT_INACTIVE,
      });
    });
  });

  describe('withdraw', () => {
    it('bakiyeyi azaltır ve DEBIT hareketi yazar', async () => {
      const { db, service } = build({ [A]: active('100.00') });

      const { transaction } = await service.withdraw({ accountId: A, amount: '100.00' });

      expect(transaction.entries).toEqual([
        expect.objectContaining({ direction: EntryDirection.DEBIT, balanceAfter: '0.00' }),
      ]);
      expect(db.balance(A)).toBe('0.00');
    });

    it('yetersiz bakiyede 422 döner, işlem numarasını hata detayına koyar', async () => {
      const { db, service } = build({ [A]: active('100.00') });

      const error = await service.withdraw({ accountId: A, amount: '100.01' }).catch((e) => e);

      expect(error.code).toBe(ErrorCode.INSUFFICIENT_BALANCE);
      expect(error.getStatus()).toBe(422);
      expect(error.details).toMatchObject({
        status: 'FAILED',
        referenceNo: expect.stringMatching(REFERENCE_NO_REGEX),
      });
      expect(db.balance(A)).toBe('100.00');
      expect(db.ledger()).toHaveLength(0);
      expect(db.dbTx.account.update).not.toHaveBeenCalled();
      expect(db.allTransactions()[0]).toMatchObject({
        status: TransactionStatus.FAILED,
        failureCode: ErrorCode.INSUFFICIENT_BALANCE,
        failureReason: 'Hesap bakiyesi yetersiz',
      });
    });
  });

  describe('transfer', () => {
    it('kaynaktan düşer, hedefe ekler; toplam para korunur', async () => {
      const { db, service } = build({ [A]: active('500.00'), [B]: active('20.00') });

      const { transaction } = await service.transfer({
        sourceAccountId: A,
        targetAccountId: B,
        amount: '120.50',
      });

      expect(db.balance(A)).toBe('379.50');
      expect(db.balance(B)).toBe('140.50');
      expect(transaction.entries).toHaveLength(2);
      expect(transaction.currency).toBe(Currency.TRY);
    });

    it('hesapları id sırasıyla kilitler (deadlock önleme)', async () => {
      const { db, service } = build({ [A]: active('100'), [B]: active('100') });

      await service.transfer({ sourceAccountId: B, targetAccountId: A, amount: '1' });

      expect(db.lockOrder).toEqual([A, B]);
    });

    it('farklı para birimli hesaplar arasında CURRENCY_MISMATCH', async () => {
      const { db, service } = build({ [A]: active('100'), [B]: active('100', Currency.USD) });

      const error = await service
        .transfer({ sourceAccountId: A, targetAccountId: B, amount: '10' })
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.CURRENCY_MISMATCH);
      expect(db.balance(A)).toBe('100.00');
      expect(db.balance(B)).toBe('100.00');
    });

    it('hedef hesap pasifse kaynaktan para düşmez (atomiklik)', async () => {
      const { db, service } = build({
        [A]: active('100'),
        [B]: { ...active('0'), status: AccountStatus.PASSIVE },
      });

      const error = await service
        .transfer({ sourceAccountId: A, targetAccountId: B, amount: '10' })
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.ACCOUNT_INACTIVE);
      expect(db.balance(A)).toBe('100.00');
    });

    it('aynı hesaba transferi kayıt oluşturmadan reddeder', async () => {
      const { db, service } = build({ [A]: active('100') });

      const error = await service
        .transfer({ sourceAccountId: A, targetAccountId: A, amount: '10' })
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.SAME_ACCOUNT_TRANSFER);
      expect(db.prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('olmayan hesap için 404 döner ve kayıt oluşturmaz', async () => {
      const { db, service } = build({ [A]: active('100') });

      const error = await service
        .transfer({ sourceAccountId: A, targetAccountId: C, amount: '10' })
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.ACCOUNT_NOT_FOUND);
      expect(error.getStatus()).toBe(404);
      expect(db.prisma.transaction.create).not.toHaveBeenCalled();
    });
  });

  describe('idempotency', () => {
    it('aynı anahtarla tekrar gelen istek ikinci kez para hareketi yaratmaz', async () => {
      const { db, service } = build({ [A]: active('100') });
      const dto = { accountId: A, amount: '30' };

      const first = await service.withdraw(dto, 'key-12345678');
      const second = await service.withdraw(dto, 'key-12345678');

      expect(second.replayed).toBe(true);
      expect(second.transaction.id).toBe(first.transaction.id);
      expect(db.balance(A)).toBe('70.00');
      expect(db.prisma.transaction.create).toHaveBeenCalledTimes(1);
    });

    it('aynı anahtar farklı istekle kullanılırsa IDEMPOTENCY_KEY_MISMATCH', async () => {
      const { service } = build({ [A]: active('100') });

      await service.withdraw({ accountId: A, amount: '30' }, 'key-12345678');
      const error = await service
        .withdraw({ accountId: A, amount: '31' }, 'key-12345678')
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.IDEMPOTENCY_KEY_MISMATCH);
    });

    it('başarısız işlemin tekrarı aynı hatayı döner, yeniden denemez', async () => {
      const { db, service } = build({ [A]: active('10') });
      const dto = { accountId: A, amount: '30' };

      await service.withdraw(dto, 'key-12345678').catch(() => undefined);
      const error = await service.withdraw(dto, 'key-12345678').catch((e) => e);

      expect(error.code).toBe(ErrorCode.INSUFFICIENT_BALANCE);
      expect(error.details.replayed).toBe(true);
      expect(db.prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('hâlâ işlenen (PENDING) isteğin tekrarına 409 TRANSACTION_IN_PROGRESS', async () => {
      const { db, service } = build({ [A]: active('100') });
      // İlk istek PENDING kaydını oluşturmuş ama henüz bitmemiş gibi davran.
      db.prisma.$transaction.mockImplementationOnce(() => new Promise(() => undefined));
      void service.withdraw({ accountId: A, amount: '30' }, 'key-12345678');
      await new Promise((r) => setImmediate(r));

      const error = await service
        .withdraw({ accountId: A, amount: '30' }, 'key-12345678')
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.TRANSACTION_IN_PROGRESS);
      expect(error.getStatus()).toBe(409);
    });
  });

  describe('denetim izi ve kullanıcı başına idempotency', () => {
    it('işlemi başlatan kullanıcıyı kaydeder', async () => {
      const { db, service } = build({ [A]: active('100') });

      await service.deposit({ accountId: A, amount: '10' }, undefined, 'user-1');

      expect(db.allTransactions()[0].initiatedByUserId).toBe('user-1');
    });

    it('farklı kullanıcıların aynı anahtarı birbirinin işlemini tetiklemez', async () => {
      const { db, service } = build({ [A]: active('100') });
      const dto = { accountId: A, amount: '10' };

      const first = await service.withdraw(dto, 'shared-key-0001', 'user-1');
      const second = await service.withdraw(dto, 'shared-key-0001', 'user-2');

      expect(second.replayed).toBe(false);
      expect(second.transaction.id).not.toBe(first.transaction.id);
      expect(db.balance(A)).toBe('80.00');
    });
  });

  describe('IBAN ile transfer', () => {
    it('hedef hesabı IBAN ile bulur', async () => {
      const { db, service } = build({ [A]: active('100'), [B]: active('0') });

      await service.transfer({
        sourceAccountId: A,
        targetAccountNumber: `IBAN-${B}`,
        amount: '25',
      });

      expect(db.balance(B)).toBe('25.00');
    });

    it('IBAN bulunamazsa 404 ve kayıt oluşmaz', async () => {
      const { db, service } = build({ [A]: active('100') });

      const error = await service
        .transfer({ sourceAccountId: A, targetAccountNumber: 'IBAN-yok', amount: '25' })
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.ACCOUNT_NOT_FOUND);
      expect(db.prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('ID ve IBAN birlikte verilemez, hiçbiri verilmezse de hata', async () => {
      const { service } = build({ [A]: active('100'), [B]: active('0') });

      await expect(
        service.transfer({
          sourceAccountId: A,
          targetAccountId: B,
          targetAccountNumber: `IBAN-${B}`,
          amount: '1',
        }),
      ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
      await expect(service.transfer({ sourceAccountId: A, amount: '1' })).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
      });
    });
  });

  describe('beklenmeyen hatalar', () => {
    it('veritabanı hatasında işlemi INTERNAL_ERROR ile FAILED yapar ve orijinal hatayı iletir', async () => {
      const { db, service } = build({ [A]: active('100') });
      const dbError = new Error('connection reset');
      db.dbTx.ledgerEntry.createMany.mockRejectedValueOnce(dbError);

      await expect(service.deposit({ accountId: A, amount: '10' })).rejects.toBe(dbError);

      expect(db.balance(A)).toBe('100.00');
      expect(db.allTransactions()[0]).toMatchObject({
        status: TransactionStatus.FAILED,
        failureCode: ErrorCode.INTERNAL_ERROR,
      });
    });
  });

  describe('findByReference', () => {
    it('olmayan işlem numarasında TRANSACTION_NOT_FOUND', async () => {
      const { db, service } = build({});
      db.prisma.transaction.findUnique.mockResolvedValueOnce(null);

      await expect(service.findByReference('TRX-20260101-0000000000')).rejects.toMatchObject({
        code: ErrorCode.TRANSACTION_NOT_FOUND,
      });
    });
  });
});

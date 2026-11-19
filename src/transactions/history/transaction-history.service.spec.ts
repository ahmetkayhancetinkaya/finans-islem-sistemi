import {
  Currency,
  EntryDirection,
  Prisma,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { AccountsService } from '../../accounts/accounts.service';
import { ResourceNotFoundException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/exceptions/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { TransactionWithEntries } from '../dto/transaction-response.dto';
import { TransactionHistoryQueryDto } from './dto/transaction-history-query.dto';
import { TransactionHistoryService } from './transaction-history.service';

const ME = '00000000-0000-4000-8000-0000000000aa';
const OTHER = '00000000-0000-4000-8000-0000000000bb';

const tx = (overrides: Partial<TransactionWithEntries>): TransactionWithEntries => ({
  id: 'tx-1',
  referenceNo: 'TRX-20261118-AAAAAAAAAA',
  type: TransactionType.TRANSFER,
  status: TransactionStatus.SUCCESS,
  amount: new Prisma.Decimal('75'),
  currency: Currency.TRY,
  sourceAccountId: ME,
  targetAccountId: OTHER,
  description: null,
  failureCode: null,
  failureReason: null,
  idempotencyKey: null,
  initiatedByUserId: null,
  createdAt: new Date('2026-11-18T10:00:00Z'),
  completedAt: new Date('2026-11-18T10:00:00Z'),
  ledgerEntries: [],
  ...overrides,
});

const ledger = (accountId: string, balanceAfter: string) => ({
  id: 'le',
  transactionId: 'tx',
  accountId,
  direction: EntryDirection.DEBIT,
  amount: new Prisma.Decimal('75'),
  balanceAfter: new Prisma.Decimal(balanceAfter),
  createdAt: new Date(),
});

describe('TransactionHistoryService', () => {
  let prisma: {
    transaction: { findMany: jest.Mock; count: jest.Mock };
    $transaction: jest.Mock;
  };
  let accounts: { getOrThrow: jest.Mock };
  let service: TransactionHistoryService;
  const query = Object.assign(new TransactionHistoryQueryDto(), { page: 2, limit: 10 });

  beforeEach(() => {
    prisma = {
      transaction: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    accounts = { getOrThrow: jest.fn().mockResolvedValue({ id: ME }) };
    service = new TransactionHistoryService(
      prisma as unknown as PrismaService,
      accounts as unknown as AccountsService,
    );
  });

  it('olmayan hesap için 404 döner ve sorgu yapmaz', async () => {
    accounts.getOrThrow.mockRejectedValue(
      new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı'),
    );

    await expect(service.findByAccount(ME, query)).rejects.toMatchObject({
      code: ErrorCode.ACCOUNT_NOT_FOUND,
    });
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });

  it('sayfalama, sıralama ve sadece bu hesabın ledger satırıyla sorgular', async () => {
    prisma.transaction.count.mockResolvedValue(25);

    const result = await service.findByAccount(ME, query);

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 10,
        take: 11, // limit + 1: fazladan satır varsa sonraki sayfa var demektir
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: expect.objectContaining({ ledgerEntries: { where: { accountId: ME } } }),
      }),
    );
    expect(result.meta).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3, nextCursor: null });
  });

  it('işlemi hesabın bakış açısından gösterir: yön, karşı hesap, işlem sonrası bakiye', async () => {
    prisma.transaction.findMany.mockResolvedValue([
      tx({
        id: 'out',
        sourceAccountId: ME,
        targetAccountId: OTHER,
        ledgerEntries: [ledger(ME, '425.00')],
      }),
      tx({
        id: 'in',
        sourceAccountId: OTHER,
        targetAccountId: ME,
        ledgerEntries: [ledger(ME, '500.00')],
      }),
      tx({ id: 'dep', type: TransactionType.DEPOSIT, sourceAccountId: null, targetAccountId: ME }),
    ]);

    const { data } = await service.findByAccount(ME, query);

    expect(data[0]).toMatchObject({
      direction: 'OUT',
      counterpartyAccountId: OTHER,
      balanceAfter: '425.00',
    });
    expect(data[1]).toMatchObject({
      direction: 'IN',
      counterpartyAccountId: OTHER,
      balanceAfter: '500.00',
    });
    expect(data[2]).toMatchObject({ direction: 'IN', counterpartyAccountId: null });
  });

  it("transferde karşı tarafın IBAN'ını ve adını gösterir", async () => {
    prisma.transaction.findMany.mockResolvedValue([
      tx({
        sourceAccountId: ME,
        targetAccountId: OTHER,
        targetAccount: {
          accountNumber: 'TR330006100519786457841326',
          customer: { firstName: 'Mehmet', lastName: 'Kaya' },
        },
      } as never),
    ]);

    const { data } = await service.findByAccount(ME, query);

    expect(data[0]).toMatchObject({
      counterpartyAccountNumber: 'TR330006100519786457841326',
      counterpartyName: 'Mehmet Kaya',
    });
  });

  it('kendi hesapları arası transferde karşı hesabın adını verir; başkasınınkini vermez', async () => {
    const party = (customerId: string, name: string | null) => ({
      accountNumber: 'TR330006100519786457841326',
      name,
      customerId,
      customer: { firstName: 'Mehmet', lastName: 'Kaya' },
    });
    prisma.transaction.findMany.mockResolvedValue([
      tx({
        sourceAccountId: ME,
        targetAccountId: OTHER,
        sourceAccount: party('c-1', 'Vadesiz'),
        targetAccount: party('c-1', 'Birikim'),
      } as never),
      tx({
        sourceAccountId: OTHER,
        targetAccountId: ME,
        sourceAccount: party('c-2', 'Gizli ad'),
        targetAccount: party('c-1', 'Vadesiz'),
      } as never),
    ]);

    const { data } = await service.findByAccount(ME, query);

    expect(data[0]).toMatchObject({ counterpartyIsOwn: true, counterpartyAccountName: 'Birikim' });
    expect(data[1]).toMatchObject({ counterpartyIsOwn: false, counterpartyAccountName: null });
  });

  it('başarısız işlemde bakiye bilgisi yerine hata kodunu gösterir', async () => {
    prisma.transaction.findMany.mockResolvedValue([
      tx({
        status: TransactionStatus.FAILED,
        failureCode: ErrorCode.INSUFFICIENT_BALANCE,
        failureReason: 'Hesap bakiyesi yetersiz',
        ledgerEntries: [],
      }),
    ]);

    const { data } = await service.findByAccount(ME, query);

    expect(data[0]).toMatchObject({
      status: 'FAILED',
      balanceAfter: null,
      failureCode: 'INSUFFICIENT_BALANCE',
    });
  });
});

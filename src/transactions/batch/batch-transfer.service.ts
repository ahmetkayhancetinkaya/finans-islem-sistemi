import { HttpStatus, Injectable } from '@nestjs/common';
import { EntryDirection, Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import { createHash } from 'crypto';
import {
  BusinessException,
  ResourceNotFoundException,
} from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/exceptions/error-codes';
import { formatMoney } from '../../common/utils/money';
import {
  isPrismaError,
  PrismaErrorCode,
  uniqueViolationTarget,
} from '../../common/utils/prisma-errors';
import { PrismaService } from '../../prisma/prisma.service';
import { Traced } from '../../tracing/traced.decorator';
import { generateReferenceNo } from '../domain/reference-number';
import {
  assertAccountActive,
  assertSameCurrency,
  assertSufficientBalance,
  LockedAccount,
} from '../domain/transaction-rules';
import { BatchTransferDto, BatchTransferResultDto } from '../dto/batch-transfer.dto';
import { TransactionResponseDto } from '../dto/transaction-response.dto';
import { MoneyMovementService } from '../movement/money-movement.service';
import { DB_TX_OPTIONS } from '../transactions.service';

interface ResolvedItem {
  targetAccountId: string;
  amount: Prisma.Decimal;
  description?: string;
  idempotencyKey?: string;
}

export interface BatchResult {
  result: BatchTransferResultDto;
  replayed: boolean;
}

const MAX_REFERENCE_ATTEMPTS = 3;

/**
 * Toplu transfer: bir kaynak hesaptan en fazla 100 alıcıya, tek veritabanı transaction'ında,
 * ya hep ya hiç (ör. maaş ödemesi). Her alıcı için ayrı bir TRANSFER işlemi ve iki ledger
 * satırı yazılır; raporlar ve ekstreler tekil transferlerle aynı şekilde görür.
 *
 * Neden ayrı bir akış? N tekil transfer ~8N sorgu ve N ayrı transaction demektir; burada sorgu
 * sayısı alıcı sayısından bağımsızdır:
 *   1 kilit (tüm hesaplar, id sırasıyla) + 1 toplu INSERT (işlemler) + 1 toplu INSERT (ledger)
 *   + 1 toplu UPDATE (bakiyeler, UPDATE ... FROM VALUES)
 * Kaynak hesap bir kez kilitlenir ve toplam tutar bir kez kontrol edilir; arada başka bir işlem
 * bakiyeyi değiştiremez.
 */
@Traced()
@Injectable()
export class BatchTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly movement: MoneyMovementService,
  ) {}

  async execute(
    dto: BatchTransferDto,
    idempotencyKey?: string,
    initiatedByUserId?: string,
  ): Promise<BatchResult> {
    const items = await this.resolveItems(dto, idempotencyKey);

    if (idempotencyKey) {
      const replay = await this.findPrevious(dto.sourceAccountId, items, initiatedByUserId);
      if (replay) return { result: replay, replayed: true };
    }

    for (let attempt = 1; ; attempt++) {
      try {
        const result = await this.prisma.$transaction(
          (tx) => this.apply(tx, dto.sourceAccountId, items, initiatedByUserId),
          DB_TX_OPTIONS,
        );
        return { result, replayed: false };
      } catch (error) {
        if (error instanceof BusinessException) {
          await this.recordFailure(dto.sourceAccountId, items, initiatedByUserId, error);
          throw error;
        }
        // İşlem numarası (çok düşük ihtimalle) çakıştıysa tüm toplu işlem yeni numaralarla denenir
        const referenceCollision =
          isPrismaError(error, PrismaErrorCode.UniqueViolation) &&
          uniqueViolationTarget(error).some((f) => f.includes('reference'));
        if (!referenceCollision || attempt >= MAX_REFERENCE_ATTEMPTS) throw error;
      }
    }
  }

  /** Atomik kısım: kilit, kurallar, işlemler, ledger ve bakiyeler tek transaction'da. */
  private async apply(
    tx: Prisma.TransactionClient,
    sourceAccountId: string,
    items: ResolvedItem[],
    initiatedByUserId?: string,
  ): Promise<BatchTransferResultDto> {
    const locked = await this.movement.lockAccounts(tx, [
      sourceAccountId,
      ...items.map((i) => i.targetAccountId),
    ]);
    const source = locked.get(sourceAccountId)!;
    const total = items.reduce((sum, i) => sum.plus(i.amount), new Prisma.Decimal(0));

    assertAccountActive(source, 'source');
    items.forEach((item, index) =>
      withItemIndex(index, () => {
        const target = locked.get(item.targetAccountId)!;
        assertAccountActive(target, 'target');
        assertSameCurrency(source, target);
      }),
    );
    assertSufficientBalance(source, total);

    const now = new Date();
    // Numaralar önceden üretilir: dönen satırlar, veritabanının döndürme sırasından bağımsız
    // olarak numarayla kalemlere eşlenir
    const references = items.map(() => generateReferenceNo());
    const created = await tx.transaction.createManyAndReturn({
      data: items.map((item, i) => ({
        referenceNo: references[i],
        type: TransactionType.TRANSFER,
        status: TransactionStatus.SUCCESS,
        amount: item.amount,
        currency: source.currency,
        sourceAccountId,
        targetAccountId: item.targetAccountId,
        description: item.description,
        idempotencyKey: item.idempotencyKey,
        initiatedByUserId,
        completedAt: now,
      })),
    });

    // Sıralı bakiyeler: aynı alıcı birden çok kez geçse de her satırın "işlem sonrası bakiyesi" doğru
    const byReference = new Map(created.map((t) => [t.referenceNo, t]));
    const ordered = references.map((ref) => byReference.get(ref)!);
    const entries: Prisma.LedgerEntryCreateManyInput[] = [];
    const touched = new Map<string, { account: LockedAccount; moves: number }>();
    const move = (
      account: LockedAccount,
      direction: EntryDirection,
      txId: string,
      amount: Prisma.Decimal,
    ) => {
      account.balance =
        direction === EntryDirection.DEBIT
          ? account.balance.minus(amount)
          : account.balance.plus(amount);
      entries.push({
        transactionId: txId,
        accountId: account.id,
        direction,
        amount,
        balanceAfter: account.balance,
      });
      const t = touched.get(account.id) ?? { account, moves: 0 };
      t.moves++;
      touched.set(account.id, t);
    };
    ordered.forEach((row, i) => {
      move(source, EntryDirection.DEBIT, row.id, items[i].amount);
      move(locked.get(items[i].targetAccountId)!, EntryDirection.CREDIT, row.id, items[i].amount);
    });

    const ledger = await tx.ledgerEntry.createManyAndReturn({ data: entries });

    // Tüm bakiyeler tek sorguda: UPDATE accounts ... FROM (VALUES (id, bakiye, hareket sayısı), ...)
    const values = [...touched.values()].map(
      ({ account, moves }) =>
        Prisma.sql`(${account.id}::uuid, ${account.balance.toFixed(4)}::numeric, ${moves}::int)`,
    );
    await tx.$executeRaw`
      UPDATE accounts AS a
      SET balance = v.balance, version = a.version + v.moves, updated_at = now()
      FROM (VALUES ${Prisma.join(values)}) AS v(id, balance, moves)
      WHERE a.id = v.id`;

    const entriesOf = (txId: string) => ledger.filter((e) => e.transactionId === txId);
    return {
      sourceAccountId,
      currency: source.currency,
      count: items.length,
      totalAmount: formatMoney(total),
      sourceBalanceAfter: formatMoney(source.balance),
      transactions: ordered.map((row) =>
        TransactionResponseDto.from({ ...row, ledgerEntries: entriesOf(row.id) }),
      ),
    };
  }

  /**
   * Alıcıları ID'ye çevirir (IBAN ile verilenler tek sorguda), kaynağın kendisine gönderimi
   * reddeder. Idempotency anahtarı verildiyse her kaleme anahtardan türetilmiş benzersiz bir
   * anahtar atanır (veritabanında kullanıcı başına benzersiz).
   */
  private async resolveItems(
    dto: BatchTransferDto,
    idempotencyKey?: string,
  ): Promise<ResolvedItem[]> {
    const ibans = [
      ...new Set(dto.items.map((i) => i.targetAccountNumber).filter((v): v is string => !!v)),
    ];
    const ids = [
      ...new Set([
        dto.sourceAccountId,
        ...dto.items.map((i) => i.targetAccountId).filter((v): v is string => !!v),
      ]),
    ];
    const accounts = await this.prisma.account.findMany({
      where: { OR: [{ id: { in: ids } }, { accountNumber: { in: ibans } }] },
      select: { id: true, accountNumber: true },
    });
    const byIban = new Map(accounts.map((a) => [a.accountNumber, a.id]));
    const known = new Set(accounts.map((a) => a.id));
    if (!known.has(dto.sourceAccountId)) {
      throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Kaynak hesap bulunamadı');
    }

    const prefix = idempotencyKey
      ? `b${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 40)}`
      : null;
    return dto.items.map((item, index) => {
      if (item.targetAccountId && item.targetAccountNumber) {
        throw itemError(
          ErrorCode.VALIDATION_ERROR,
          'targetAccountId ve targetAccountNumber birlikte verilemez',
          index,
          HttpStatus.BAD_REQUEST,
        );
      }
      const targetAccountId = item.targetAccountId ?? byIban.get(item.targetAccountNumber ?? '');
      if (!targetAccountId || !known.has(targetAccountId)) {
        throw itemError(
          ErrorCode.ACCOUNT_NOT_FOUND,
          'Alıcı hesap bulunamadı',
          index,
          HttpStatus.NOT_FOUND,
        );
      }
      if (targetAccountId === dto.sourceAccountId) {
        throw itemError(
          ErrorCode.SAME_ACCOUNT_TRANSFER,
          'Kaynak ve hedef hesap aynı olamaz',
          index,
        );
      }
      return {
        targetAccountId,
        amount: new Prisma.Decimal(item.amount),
        description: item.description,
        idempotencyKey: prefix ? `${prefix}.${index}` : undefined,
      };
    });
  }

  /** Aynı anahtarla daha önce işlenmiş toplu transfer varsa sonucunu (veya hatasını) döndürür. */
  private async findPrevious(
    sourceAccountId: string,
    items: ResolvedItem[],
    userId?: string,
  ): Promise<BatchTransferResultDto | null> {
    const keys = items.map((i) => i.idempotencyKey!);
    const previous = await this.prisma.transaction.findMany({
      where: { initiatedByUserId: userId ?? null, idempotencyKey: { in: keys } },
      include: { ledgerEntries: true },
    });
    if (previous.length === 0) return null;

    const byKey = new Map(previous.map((t) => [t.idempotencyKey, t]));
    const rows = keys.map((k) => byKey.get(k));
    const same =
      rows.every(Boolean) &&
      rows.every(
        (t, i) =>
          t!.sourceAccountId === sourceAccountId &&
          t!.targetAccountId === items[i].targetAccountId &&
          t!.amount.equals(items[i].amount),
      );
    if (!same) {
      throw new BusinessException(
        ErrorCode.IDEMPOTENCY_KEY_MISMATCH,
        'Bu Idempotency-Key daha önce farklı bir istek için kullanılmış',
      );
    }

    const failed = rows.find((t) => t!.status === TransactionStatus.FAILED);
    if (failed) {
      throw new BusinessException(
        (failed.failureCode as ErrorCode) ?? ErrorCode.INTERNAL_ERROR,
        failed.failureReason ?? 'Toplu transfer başarısız oldu',
        undefined,
        { replayed: true },
      );
    }

    const total = items.reduce((sum, i) => sum.plus(i.amount), new Prisma.Decimal(0));
    const lastDebit = rows[rows.length - 1]!.ledgerEntries.find(
      (e) => e.direction === EntryDirection.DEBIT,
    );
    return {
      sourceAccountId,
      currency: rows[0]!.currency,
      count: rows.length,
      totalAmount: formatMoney(total),
      sourceBalanceAfter: lastDebit ? formatMoney(lastDebit.balanceAfter) : '0.00',
      transactions: rows.map((t) => TransactionResponseDto.from(t!)),
    };
  }

  /**
   * Kural ihlalinde para hareket etmez; yine de her kalem FAILED olarak kaydedilir: istatistiklerde
   * görünür ve aynı Idempotency-Key ile tekrar gönderilirse aynı hata döner.
   */
  private async recordFailure(
    sourceAccountId: string,
    items: ResolvedItem[],
    userId: string | undefined,
    error: BusinessException,
  ): Promise<void> {
    const currency = (
      await this.prisma.account.findUnique({
        where: { id: sourceAccountId },
        select: { currency: true },
      })
    )?.currency;
    if (!currency) return;
    const now = new Date();
    await this.prisma.transaction.createMany({
      data: items.map((item) => ({
        referenceNo: generateReferenceNo(),
        type: TransactionType.TRANSFER,
        status: TransactionStatus.FAILED,
        amount: item.amount,
        currency,
        sourceAccountId,
        targetAccountId: item.targetAccountId,
        description: item.description,
        idempotencyKey: item.idempotencyKey,
        initiatedByUserId: userId,
        failureCode: error.code,
        failureReason: error.message,
        completedAt: now,
      })),
      skipDuplicates: true,
    });
  }
}

/** Kural ihlali bir kaleme aitse hata detayına kalemin sırasını ekler. */
function withItemIndex(index: number, check: () => void): void {
  try {
    check();
  } catch (error) {
    if (error instanceof BusinessException) {
      throw itemError(error.code, error.message, index, error.getStatus());
    }
    throw error;
  }
}

function itemError(
  code: ErrorCode,
  message: string,
  itemIndex: number,
  status?: HttpStatus,
): BusinessException {
  return new BusinessException(code, message, status, { itemIndex });
}

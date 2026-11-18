import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import {
  Currency,
  EntryDirection,
  Prisma,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import {
  BusinessException,
  ResourceNotFoundException,
  ValidationException,
} from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import {
  isPrismaError,
  PrismaErrorCode,
  uniqueViolationTarget,
} from '../common/utils/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { generateReferenceNo } from './domain/reference-number';
import {
  assertAccountActive,
  assertSameCurrency,
  assertSufficientBalance,
  LockedAccount,
} from './domain/transaction-rules';
import { DepositDto, TransferDto, WithdrawDto } from './dto/money-operation.dto';
import { TransactionResponseDto, TransactionWithEntries } from './dto/transaction-response.dto';

/** Tüm para hareketlerinin ortak tarifi: yükleme, çekme ve transfer bunun özel halleri. */
interface MoneyCommand {
  type: TransactionType;
  amount: Prisma.Decimal;
  /** Para çıkan hesap (yüklemede yok) */
  sourceAccountId: string | null;
  /** Para giren hesap (çekmede yok) */
  targetAccountId: string | null;
  description?: string;
  idempotencyKey?: string;
  /** Denetim izi: işlemi başlatan kullanıcı. Idempotency anahtarları da kullanıcı başınadır. */
  initiatedByUserId?: string;
}

export interface ExecutionResult {
  transaction: TransactionResponseDto;
  /** true ise bu istek daha önce işlenmiş, kayıtlı sonuç tekrar döndürüldü. */
  replayed: boolean;
}

const MAX_REFERENCE_ATTEMPTS = 3;
const DB_TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 };

@Traced()
@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name);

  constructor(private readonly prisma: PrismaService) {}

  deposit(
    dto: DepositDto,
    idempotencyKey?: string,
    initiatedByUserId?: string,
  ): Promise<ExecutionResult> {
    return this.execute({
      type: TransactionType.DEPOSIT,
      amount: new Prisma.Decimal(dto.amount),
      sourceAccountId: null,
      targetAccountId: dto.accountId,
      description: dto.description,
      idempotencyKey,
      initiatedByUserId,
    });
  }

  withdraw(
    dto: WithdrawDto,
    idempotencyKey?: string,
    initiatedByUserId?: string,
  ): Promise<ExecutionResult> {
    return this.execute({
      type: TransactionType.WITHDRAWAL,
      amount: new Prisma.Decimal(dto.amount),
      sourceAccountId: dto.accountId,
      targetAccountId: null,
      description: dto.description,
      idempotencyKey,
      initiatedByUserId,
    });
  }

  async transfer(
    dto: TransferDto,
    idempotencyKey?: string,
    initiatedByUserId?: string,
  ): Promise<ExecutionResult> {
    return this.execute({
      type: TransactionType.TRANSFER,
      amount: new Prisma.Decimal(dto.amount),
      sourceAccountId: dto.sourceAccountId,
      targetAccountId: await this.resolveTargetAccountId(dto),
      description: dto.description,
      idempotencyKey,
      initiatedByUserId,
    });
  }

  /**
   * Hedef hesap ID ile veya IBAN ile verilebilir (tam olarak biri). Müşteriler karşı tarafı
   * IBAN ile bilir; başka müşterilerin hesap ID'lerini görmezler.
   */
  private async resolveTargetAccountId(dto: TransferDto): Promise<string> {
    if (dto.targetAccountId && dto.targetAccountNumber) {
      throw new ValidationException('targetAccountId ve targetAccountNumber birlikte verilemez');
    }
    if (dto.targetAccountId) return dto.targetAccountId;
    if (!dto.targetAccountNumber) {
      throw new ValidationException('targetAccountId veya targetAccountNumber verilmeli');
    }

    const target = await this.prisma.account.findUnique({
      where: { accountNumber: dto.targetAccountNumber },
      select: { id: true },
    });
    if (!target) {
      throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hedef hesap bulunamadı');
    }
    return target.id;
  }

  async findOne(id: string): Promise<TransactionResponseDto> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id },
      include: { ledgerEntries: true },
    });
    return TransactionResponseDto.from(this.orThrowNotFound(tx));
  }

  async findByReference(referenceNo: string): Promise<TransactionResponseDto> {
    const tx = await this.prisma.transaction.findUnique({
      where: { referenceNo },
      include: { ledgerEntries: true },
    });
    return TransactionResponseDto.from(this.orThrowNotFound(tx));
  }

  // ------------------------------------------------------------------ akış

  /**
   * Her para hareketi aynı adımlardan geçer:
   *  1. Ön kontroller (aynı hesap, hesaplar var mı) -> kayıt oluşmadan reddedilir.
   *  2. Idempotency: aynı anahtarla gelen tekrar istek, kayıtlı sonucu döndürür.
   *  3. İşlem PENDING olarak kaydedilir (işlem numarası burada doğar).
   *  4. Tek bir veritabanı transaction'ı içinde: hesaplar kilitlenir, kurallar kontrol edilir,
   *     bakiyeler ve ledger yazılır, durum SUCCESS olur. Ya hepsi olur ya hiçbiri.
   *  5. Kural ihlali/hata olursa değişiklikler geri alınır, işlem FAILED olarak işaretlenir.
   */
  private async execute(cmd: MoneyCommand): Promise<ExecutionResult> {
    if (cmd.sourceAccountId && cmd.sourceAccountId === cmd.targetAccountId) {
      throw new BusinessException(
        ErrorCode.SAME_ACCOUNT_TRANSFER,
        'Kaynak ve hedef hesap aynı olamaz',
      );
    }

    if (cmd.idempotencyKey) {
      const existing = await this.findByIdempotencyKey(cmd.idempotencyKey, cmd.initiatedByUserId);
      if (existing) return this.replay(existing, cmd);
    }

    const currency = await this.resolveCurrency(cmd);

    let pending: TransactionWithEntries;
    try {
      pending = await this.createPending(cmd, currency);
    } catch (error) {
      // Aynı anahtarla iki istek aynı anda geldiyse ikincisi unique index'e takılır.
      if (cmd.idempotencyKey && this.isIdempotencyKeyConflict(error)) {
        const existing = await this.findByIdempotencyKey(cmd.idempotencyKey, cmd.initiatedByUserId);
        if (existing) return this.replay(existing, cmd);
      }
      throw error;
    }

    try {
      const completed = await this.prisma.$transaction(
        (tx) => this.applyMovement(tx, pending.id, cmd),
        DB_TX_OPTIONS,
      );
      return { transaction: TransactionResponseDto.from(completed), replayed: false };
    } catch (error) {
      const failure =
        error instanceof BusinessException
          ? { code: error.code, reason: error.message }
          : {
              code: ErrorCode.INTERNAL_ERROR,
              reason: 'İşlem sırasında beklenmeyen bir hata oluştu',
            };

      await this.markFailed(pending.id, failure.code, failure.reason);

      if (error instanceof BusinessException) {
        throw this.withTransactionInfo(error, pending);
      }
      throw error;
    }
  }

  /**
   * Veritabanı transaction'ı içinde çalışır. Hesap satırları SELECT ... FOR UPDATE ile
   * kilitlenir: aynı hesaba eşzamanlı gelen diğer işlemler bu transaction bitene kadar bekler.
   * Böylece iki eşzamanlı çekim aynı bakiyeyi görüp hesabı eksiye düşüremez.
   */
  private async applyMovement(
    tx: Prisma.TransactionClient,
    transactionId: string,
    cmd: MoneyCommand,
  ): Promise<TransactionWithEntries> {
    const locked = await this.lockAccounts(tx, [cmd.sourceAccountId, cmd.targetAccountId]);
    const source = cmd.sourceAccountId ? locked.get(cmd.sourceAccountId) : undefined;
    const target = cmd.targetAccountId ? locked.get(cmd.targetAccountId) : undefined;

    if (source) assertAccountActive(source, 'source');
    if (target) assertAccountActive(target, 'target');
    if (source && target) assertSameCurrency(source, target);
    if (source) assertSufficientBalance(source, cmd.amount);

    const entries: Prisma.LedgerEntryCreateManyInput[] = [];

    if (source) {
      const balanceAfter = source.balance.minus(cmd.amount);
      await tx.account.update({
        where: { id: source.id },
        data: { balance: balanceAfter, version: { increment: 1 } },
      });
      entries.push({
        transactionId,
        accountId: source.id,
        direction: EntryDirection.DEBIT,
        amount: cmd.amount,
        balanceAfter,
      });
    }

    if (target) {
      const balanceAfter = target.balance.plus(cmd.amount);
      await tx.account.update({
        where: { id: target.id },
        data: { balance: balanceAfter, version: { increment: 1 } },
      });
      entries.push({
        transactionId,
        accountId: target.id,
        direction: EntryDirection.CREDIT,
        amount: cmd.amount,
        balanceAfter,
      });
    }

    await tx.ledgerEntry.createMany({ data: entries });

    return tx.transaction.update({
      where: { id: transactionId },
      data: { status: TransactionStatus.SUCCESS, completedAt: new Date() },
      include: { ledgerEntries: true },
    });
  }

  /**
   * Hesapları her zaman aynı sırada (id'ye göre) kilitler. A->B ve B->A transferleri
   * aynı anda gelse bile ikisi de önce aynı hesabı kilitlemeye çalışır: deadlock oluşmaz.
   */
  private async lockAccounts(
    tx: Prisma.TransactionClient,
    ids: (string | null)[],
  ): Promise<Map<string, LockedAccount>> {
    const sorted = [...new Set(ids.filter((id): id is string => !!id))].sort();
    const locked = new Map<string, LockedAccount>();

    for (const id of sorted) {
      const rows = await tx.$queryRaw<LockedAccount[]>`
        SELECT id, balance, status::text AS status, currency::text AS currency
        FROM accounts
        WHERE id = ${id}::uuid
        FOR UPDATE`;
      if (rows.length === 0) {
        throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı');
      }
      locked.set(id, { ...rows[0], balance: new Prisma.Decimal(rows[0].balance) });
    }
    return locked;
  }

  // ------------------------------------------------------------------ yardımcılar

  /** Hesapların varlığını kontrol eder ve işlemin para birimini belirler. */
  private async resolveCurrency(cmd: MoneyCommand): Promise<Currency> {
    const ids = [cmd.sourceAccountId, cmd.targetAccountId].filter((id): id is string => !!id);
    const accounts = await this.prisma.account.findMany({
      where: { id: { in: ids } },
      select: { id: true, currency: true },
    });

    for (const id of ids) {
      if (!accounts.some((a) => a.id === id)) {
        throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı');
      }
    }

    const primaryId = cmd.sourceAccountId ?? cmd.targetAccountId;
    return accounts.find((a) => a.id === primaryId)!.currency;
  }

  private async createPending(
    cmd: MoneyCommand,
    currency: Currency,
  ): Promise<TransactionWithEntries> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.transaction.create({
          data: {
            referenceNo: generateReferenceNo(),
            type: cmd.type,
            amount: cmd.amount,
            currency,
            sourceAccountId: cmd.sourceAccountId,
            targetAccountId: cmd.targetAccountId,
            description: cmd.description,
            idempotencyKey: cmd.idempotencyKey,
            initiatedByUserId: cmd.initiatedByUserId,
          },
        });
      } catch (error) {
        const referenceCollision =
          isPrismaError(error, PrismaErrorCode.UniqueViolation) &&
          uniqueViolationTarget(error).some((f) => f.includes('reference'));
        if (!referenceCollision || attempt >= MAX_REFERENCE_ATTEMPTS) throw error;
      }
    }
  }

  private async markFailed(id: string, code: string, reason: string): Promise<void> {
    try {
      await this.prisma.transaction.update({
        where: { id },
        data: {
          status: TransactionStatus.FAILED,
          failureCode: code,
          failureReason: reason,
          completedAt: new Date(),
        },
      });
    } catch (error) {
      // İşlem PENDING kalır; orijinal hatanın üzerine yazmamak için sadece loglanır.
      this.logger.error(`İşlem ${id} FAILED olarak işaretlenemedi`, (error as Error).stack);
    }
  }

  /** Anahtar kullanıcı başınadır: başka bir kullanıcının aynı anahtarlı işlemi bulunmaz. */
  private findByIdempotencyKey(
    key: string,
    userId: string | undefined,
  ): Promise<TransactionWithEntries | null> {
    return this.prisma.transaction.findFirst({
      where: { idempotencyKey: key, initiatedByUserId: userId ?? null },
      include: { ledgerEntries: true },
    });
  }

  /** Daha önce işlenmiş isteği tekrar işlemeden, kayıtlı sonucunu döndürür. */
  private replay(existing: TransactionWithEntries, cmd: MoneyCommand): ExecutionResult {
    const sameRequest =
      existing.type === cmd.type &&
      existing.amount.equals(cmd.amount) &&
      existing.sourceAccountId === cmd.sourceAccountId &&
      existing.targetAccountId === cmd.targetAccountId;

    if (!sameRequest) {
      throw new BusinessException(
        ErrorCode.IDEMPOTENCY_KEY_MISMATCH,
        'Bu Idempotency-Key daha önce farklı bir istek için kullanılmış',
      );
    }

    if (existing.status === TransactionStatus.PENDING) {
      throw new BusinessException(
        ErrorCode.TRANSACTION_IN_PROGRESS,
        'Aynı istek şu anda işleniyor, lütfen daha sonra tekrar sorgulayın',
        HttpStatus.CONFLICT,
        { transactionId: existing.id, referenceNo: existing.referenceNo },
      );
    }

    if (existing.status === TransactionStatus.FAILED) {
      throw new BusinessException(
        (existing.failureCode as ErrorCode) ?? ErrorCode.INTERNAL_ERROR,
        existing.failureReason ?? 'İşlem başarısız oldu',
        undefined,
        {
          transactionId: existing.id,
          referenceNo: existing.referenceNo,
          status: existing.status,
          replayed: true,
        },
      );
    }

    return { transaction: TransactionResponseDto.from(existing), replayed: true };
  }

  /** Hata cevabına başarısız işlemin numarasını ekler; kullanıcı işlemi sonradan bulabilir. */
  private withTransactionInfo(
    error: BusinessException,
    pending: TransactionWithEntries,
  ): BusinessException {
    return new BusinessException(error.code, error.message, error.getStatus(), {
      ...error.details,
      transactionId: pending.id,
      referenceNo: pending.referenceNo,
      status: TransactionStatus.FAILED,
    });
  }

  private isIdempotencyKeyConflict(error: unknown): boolean {
    return (
      isPrismaError(error, PrismaErrorCode.UniqueViolation) &&
      uniqueViolationTarget(error).some((f) => f.includes('idempotency'))
    );
  }

  private orThrowNotFound<T>(value: T | null): T {
    if (!value) {
      throw new ResourceNotFoundException(ErrorCode.TRANSACTION_NOT_FOUND, 'İşlem bulunamadı');
    }
    return value;
  }
}

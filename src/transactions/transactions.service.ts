import { Injectable } from '@nestjs/common';
import { Currency, Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import {
  BusinessException,
  ResourceNotFoundException,
  ValidationException,
} from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { isTransientDbError } from '../common/utils/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { Traced } from '../tracing/traced.decorator';
import { MoneyCommand } from './domain/money-command';
import { DepositDto, TransferDto, WithdrawDto } from './dto/money-operation.dto';
import { TransactionResponseDto, TransactionWithEntries } from './dto/transaction-response.dto';
import { ExecutionResult, IdempotencyService } from './idempotency/idempotency.service';
import { MoneyMovementService } from './movement/money-movement.service';
import { TransactionRecordService } from './records/transaction-record.service';

export type { ExecutionResult } from './idempotency/idempotency.service';

/** Veritabanı transaction'ının kilit bekleme ve toplam süre sınırları (ms) */
export const DB_TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 };

/**
 * Para hareketlerinin akışını yönetir (orkestrasyon). Adımların kendisi ayrı sınıflarda:
 *  - IdempotencyService: tekrar gönderilen isteği tanıyıp kayıtlı sonucu döndürme
 *  - TransactionRecordService: PENDING kaydı, FAILED işaretleme, okuma
 *  - MoneyMovementService: kilit, kurallar, bakiye ve ledger (atomik kısım)
 */
@Traced()
@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly movement: MoneyMovementService,
    private readonly records: TransactionRecordService,
  ) {}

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

  findOne(id: string): Promise<TransactionResponseDto> {
    return this.records.findOne(id);
  }

  findByReference(referenceNo: string): Promise<TransactionResponseDto> {
    return this.records.findByReference(referenceNo);
  }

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
      const existing = await this.idempotency.find(cmd.idempotencyKey, cmd.initiatedByUserId);
      if (existing) return this.idempotency.replay(existing, cmd);
    }

    const currency = await this.resolveCurrency(cmd);

    let pending: TransactionWithEntries;
    try {
      pending = await this.records.createPending(cmd, currency);
    } catch (error) {
      if (cmd.idempotencyKey && this.idempotency.isKeyConflict(error)) {
        const existing = await this.idempotency.find(cmd.idempotencyKey, cmd.initiatedByUserId);
        if (existing) return this.idempotency.replay(existing, cmd);
      }
      throw error;
    }

    try {
      const completed = await this.prisma.$transaction(
        (tx) => this.movement.apply(tx, pending.id, cmd),
        DB_TX_OPTIONS,
      );
      return { transaction: TransactionResponseDto.from(completed), replayed: false };
    } catch (error) {
      const failure =
        error instanceof BusinessException
          ? { code: error.code, reason: error.message }
          : isTransientDbError(error)
            ? {
                code: ErrorCode.SERVICE_BUSY,
                reason: 'Sistem yoğunluğu nedeniyle işlem yapılamadı',
              }
            : {
                code: ErrorCode.INTERNAL_ERROR,
                reason: 'İşlem sırasında beklenmeyen bir hata oluştu',
              };

      await this.records.markFailed(pending.id, failure.code, failure.reason);

      if (error instanceof BusinessException) {
        throw withTransactionInfo(error, pending);
      }
      throw error;
    }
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
}

/** Hata cevabına başarısız işlemin numarasını ekler; kullanıcı işlemi sonradan bulabilir. */
function withTransactionInfo(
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

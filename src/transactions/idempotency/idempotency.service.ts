import { HttpStatus, Injectable } from '@nestjs/common';
import { TransactionStatus } from '@prisma/client';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/exceptions/error-codes';
import {
  isPrismaError,
  PrismaErrorCode,
  uniqueViolationTarget,
} from '../../common/utils/prisma-errors';
import { PrismaService } from '../../prisma/prisma.service';
import { Traced } from '../../tracing/traced.decorator';
import { MoneyCommand } from '../domain/money-command';
import { TransactionResponseDto, TransactionWithEntries } from '../dto/transaction-response.dto';

export interface ExecutionResult {
  transaction: TransactionResponseDto;
  /** true ise bu istek daha önce işlenmiş, kayıtlı sonuç tekrar döndürüldü. */
  replayed: boolean;
}

/**
 * Tekrar gönderilen isteklerin (aynı Idempotency-Key) paranın ikinci kez hareket etmesine yol
 * açmamasını sağlar. Anahtar kullanıcı başınadır; veritabanında (initiated_by_user_id,
 * idempotency_key) benzersizdir, bu yüzden aynı anda gelen iki istekte de tek işlem oluşur.
 */
@Traced()
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Anahtar kullanıcı başınadır: başka bir kullanıcının aynı anahtarlı işlemi bulunmaz. */
  find(key: string, userId: string | undefined): Promise<TransactionWithEntries | null> {
    return this.prisma.transaction.findFirst({
      where: { idempotencyKey: key, initiatedByUserId: userId ?? null },
      include: { ledgerEntries: true },
    });
  }

  /** Daha önce işlenmiş isteği tekrar işlemeden, kayıtlı sonucunu döndürür. */
  replay(existing: TransactionWithEntries, cmd: MoneyCommand): ExecutionResult {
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

  /** Aynı anahtarla iki istek aynı anda geldiyse ikincisi unique index'e takılır. */
  isKeyConflict(error: unknown): boolean {
    return (
      isPrismaError(error, PrismaErrorCode.UniqueViolation) &&
      uniqueViolationTarget(error).some((f) => f.includes('idempotency'))
    );
  }
}

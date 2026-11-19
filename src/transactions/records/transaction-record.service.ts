import { Injectable, Logger } from '@nestjs/common';
import { Currency, TransactionStatus } from '@prisma/client';
import { ResourceNotFoundException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/exceptions/error-codes';
import {
  isPrismaError,
  PrismaErrorCode,
  uniqueViolationTarget,
} from '../../common/utils/prisma-errors';
import { PrismaService } from '../../prisma/prisma.service';
import { Traced } from '../../tracing/traced.decorator';
import { MoneyCommand } from '../domain/money-command';
import { generateReferenceNo } from '../domain/reference-number';
import { TransactionResponseDto, TransactionWithEntries } from '../dto/transaction-response.dto';

const MAX_REFERENCE_ATTEMPTS = 3;

/**
 * İşlem kayıtlarının yazılması ve okunması: PENDING kaydı (işlem numarası burada doğar),
 * FAILED olarak işaretleme, numara veya ID ile bulma.
 */
@Traced()
@Injectable()
export class TransactionRecordService {
  private readonly logger = new Logger(TransactionRecordService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** İşlem numarası (çok düşük ihtimalle) çakışırsa yeni numarayla tekrar denenir. */
  async createPending(cmd: MoneyCommand, currency: Currency): Promise<TransactionWithEntries> {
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

  async markFailed(id: string, code: string, reason: string): Promise<void> {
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
      // İşlem PENDING kalır (zamanlanmış görev sonra kapatır); orijinal hatanın üzerine
      // yazmamak için sadece loglanır.
      this.logger.error({ msg: 'mark_failed_error', transactionId: id }, (error as Error).stack);
    }
  }

  async findOne(id: string): Promise<TransactionResponseDto> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id },
      include: { ledgerEntries: true },
    });
    return TransactionResponseDto.from(orThrowNotFound(tx));
  }

  async findByReference(referenceNo: string): Promise<TransactionResponseDto> {
    const tx = await this.prisma.transaction.findUnique({
      where: { referenceNo },
      include: { ledgerEntries: true },
    });
    return TransactionResponseDto.from(orThrowNotFound(tx));
  }
}

function orThrowNotFound<T>(value: T | null): T {
  if (!value) {
    throw new ResourceNotFoundException(ErrorCode.TRANSACTION_NOT_FOUND, 'İşlem bulunamadı');
  }
  return value;
}

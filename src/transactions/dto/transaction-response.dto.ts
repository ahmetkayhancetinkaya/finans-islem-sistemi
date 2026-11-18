import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Currency,
  EntryDirection,
  LedgerEntry,
  Transaction,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { formatMoney } from '../../common/utils/money';

export class LedgerEntryResponseDto {
  @ApiProperty({ format: 'uuid' })
  accountId: string;

  @ApiProperty({ enum: EntryDirection, description: 'CREDIT: hesaba giriş, DEBIT: hesaptan çıkış' })
  direction: EntryDirection;

  @ApiProperty({ example: '150.75' })
  amount: string;

  @ApiProperty({ example: '1099.75', description: 'Hareket sonrası hesap bakiyesi' })
  balanceAfter: string;

  @ApiProperty()
  createdAt: Date;

  static from(entry: LedgerEntry): LedgerEntryResponseDto {
    return {
      accountId: entry.accountId,
      direction: entry.direction,
      amount: formatMoney(entry.amount),
      balanceAfter: formatMoney(entry.balanceAfter),
      createdAt: entry.createdAt,
    };
  }
}

export type TransactionWithEntries = Transaction & { ledgerEntries?: LedgerEntry[] };

export class TransactionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'TRX-20261118-8F3K2Q9ZLM' })
  referenceNo: string;

  @ApiProperty({ enum: TransactionType })
  type: TransactionType;

  @ApiProperty({ enum: TransactionStatus })
  status: TransactionStatus;

  @ApiProperty({ example: '150.75' })
  amount: string;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  sourceAccountId: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  targetAccountId: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'INSUFFICIENT_BALANCE' })
  failureCode: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Hesap bakiyesi yetersiz' })
  failureReason: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  completedAt: Date | null;

  @ApiProperty({ type: [LedgerEntryResponseDto], description: 'İşlemin hesaplara etkisi' })
  entries: LedgerEntryResponseDto[];

  static from(tx: TransactionWithEntries): TransactionResponseDto {
    return {
      id: tx.id,
      referenceNo: tx.referenceNo,
      type: tx.type,
      status: tx.status,
      amount: formatMoney(tx.amount),
      currency: tx.currency,
      sourceAccountId: tx.sourceAccountId,
      targetAccountId: tx.targetAccountId,
      description: tx.description,
      failureCode: tx.failureCode,
      failureReason: tx.failureReason,
      createdAt: tx.createdAt,
      completedAt: tx.completedAt,
      entries: (tx.ledgerEntries ?? []).map(LedgerEntryResponseDto.from),
    };
  }
}

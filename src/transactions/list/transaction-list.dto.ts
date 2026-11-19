import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Currency, Transaction, TransactionStatus, TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsISO8601, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { KeysetPageMetaDto, KeysetPaginationQueryDto } from '../../common/dto/keyset-pagination';
import { formatMoney } from '../../common/utils/money';
import {
  AMOUNT_FILTER_REGEX,
  HISTORY_SORT_FIELDS,
  HistorySortField,
  toArray,
} from '../history/dto/transaction-history-query.dto';
import { AccountPartyDto, AccountPartyRow } from '../dto/account-party.dto';

/** Çalışanın tüm işlemleri filtrelediği liste (GET /transactions). */
export class TransactionListQueryDto extends KeysetPaginationQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsISO8601({ strict: true })
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsISO8601({ strict: true })
  endDate?: string;

  @ApiPropertyOptional({ enum: TransactionType, isArray: true })
  @IsOptional()
  @Transform(toArray)
  @IsEnum(TransactionType, { each: true })
  type?: TransactionType[];

  @ApiPropertyOptional({ enum: TransactionStatus, isArray: true })
  @IsOptional()
  @Transform(toArray)
  @IsEnum(TransactionStatus, { each: true })
  status?: TransactionStatus[];

  @ApiPropertyOptional({ enum: Currency })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsEnum(Currency)
  currency?: Currency;

  @ApiPropertyOptional({ example: '100.00' })
  @IsOptional()
  @Matches(AMOUNT_FILTER_REGEX, {
    message: 'minAmount en fazla 2 ondalıklı pozitif bir tutar olmalı',
  })
  minAmount?: string;

  @ApiPropertyOptional({ example: '5000.00' })
  @IsOptional()
  @Matches(AMOUNT_FILTER_REGEX, {
    message: 'maxAmount en fazla 2 ondalıklı pozitif bir tutar olmalı',
  })
  maxAmount?: string;

  /** İşlem numarası (TRX-...) veya IBAN'ın bir kısmı */
  @ApiPropertyOptional({ example: 'TRX-20261118', description: 'İşlem numarası veya IBAN (kısmi)' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value,
  )
  @IsString()
  @MaxLength(34)
  search?: string;

  @ApiPropertyOptional({ enum: HISTORY_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(HISTORY_SORT_FIELDS)
  sortBy: HistorySortField = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsIn(['asc', 'desc'])
  sortOrder: 'asc' | 'desc' = 'desc';
}

export type TransactionWithParties = Transaction & {
  sourceAccount: AccountPartyRow | null;
  targetAccount: AccountPartyRow | null;
};

export class TransactionListItemDto {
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

  @ApiPropertyOptional({ type: AccountPartyDto, nullable: true, description: 'Yüklemede boş' })
  source: AccountPartyDto | null;

  @ApiPropertyOptional({ type: AccountPartyDto, nullable: true, description: 'Çekimde boş' })
  target: AccountPartyDto | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'INSUFFICIENT_BALANCE' })
  failureCode: string | null;

  @ApiProperty()
  createdAt: Date;

  static from(tx: TransactionWithParties): TransactionListItemDto {
    return {
      id: tx.id,
      referenceNo: tx.referenceNo,
      type: tx.type,
      status: tx.status,
      amount: formatMoney(tx.amount),
      currency: tx.currency,
      source: AccountPartyDto.from(tx.sourceAccountId, tx.sourceAccount),
      target: AccountPartyDto.from(tx.targetAccountId, tx.targetAccount),
      description: tx.description,
      failureCode: tx.failureCode,
      createdAt: tx.createdAt,
    };
  }
}

export class TransactionListDto {
  @ApiProperty({ type: [TransactionListItemDto] })
  data: TransactionListItemDto[];

  @ApiProperty({ type: KeysetPageMetaDto })
  meta: KeysetPageMetaDto;
}

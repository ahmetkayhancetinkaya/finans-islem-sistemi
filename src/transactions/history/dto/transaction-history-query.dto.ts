import { ApiPropertyOptional } from '@nestjs/swagger';
import { TransactionStatus, TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsISO8601, IsOptional, Matches } from 'class-validator';
import { KeysetPaginationQueryDto } from '../../../common/dto/keyset-pagination';

export enum TransactionDirection {
  IN = 'IN', // hesaba giren
  OUT = 'OUT', // hesaptan çıkan
}

export const HISTORY_SORT_FIELDS = ['createdAt', 'amount'] as const;
export type HistorySortField = (typeof HISTORY_SORT_FIELDS)[number];

export const AMOUNT_FILTER_REGEX = /^\d{1,15}(\.\d{1,2})?$/;

/** ?type=DEPOSIT&type=TRANSFER veya ?type=DEPOSIT,TRANSFER -> ['DEPOSIT', 'TRANSFER'] */
export const toArray = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  const list = Array.isArray(value) ? value : String(value).split(',');
  return list.map((v) => String(v).trim().toUpperCase()).filter(Boolean);
};

export class TransactionHistoryQueryDto extends KeysetPaginationQueryDto {
  @ApiPropertyOptional({
    example: '2026-11-01',
    description: 'Başlangıç (dahil). Tarih veya tarih-saat, ISO 8601. Saat yoksa UTC gün başı.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  startDate?: string;

  @ApiPropertyOptional({
    example: '2026-11-30',
    description: 'Bitiş (dahil). Sadece tarih verilirse o günün tamamı dahildir (UTC).',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  endDate?: string;

  @ApiPropertyOptional({
    enum: TransactionType,
    isArray: true,
    description: 'Bir veya birden fazla tür: ?type=DEPOSIT&type=TRANSFER',
  })
  @IsOptional()
  @Transform(toArray)
  @IsEnum(TransactionType, { each: true })
  type?: TransactionType[];

  @ApiPropertyOptional({ enum: TransactionStatus, isArray: true })
  @IsOptional()
  @Transform(toArray)
  @IsEnum(TransactionStatus, { each: true })
  status?: TransactionStatus[];

  @ApiPropertyOptional({
    enum: TransactionDirection,
    description: 'IN: hesaba giren, OUT: hesaptan çıkan',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsEnum(TransactionDirection)
  direction?: TransactionDirection;

  @ApiPropertyOptional({ example: '100.00', description: 'Minimum tutar (dahil)' })
  @IsOptional()
  @Matches(AMOUNT_FILTER_REGEX, {
    message: 'minAmount en fazla 2 ondalıklı pozitif bir tutar olmalı',
  })
  minAmount?: string;

  @ApiPropertyOptional({ example: '5000.00', description: 'Maksimum tutar (dahil)' })
  @IsOptional()
  @Matches(AMOUNT_FILTER_REGEX, {
    message: 'maxAmount en fazla 2 ondalıklı pozitif bir tutar olmalı',
  })
  maxAmount?: string;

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

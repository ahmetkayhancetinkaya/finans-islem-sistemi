import { ApiPropertyOptional } from '@nestjs/swagger';
import { Currency } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { ReportPeriod } from '../domain/period-buckets';

const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.toUpperCase() : value;

/** Tüm raporların ortak tarih aralığı parametreleri. */
export class DateRangeQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Başlangıç (dahil), ISO 8601, UTC' })
  @IsOptional()
  @IsISO8601({ strict: true })
  startDate?: string;

  @ApiPropertyOptional({
    example: '2026-11-30',
    description: 'Bitiş (dahil). Sadece tarih verilirse o günün tamamı dahildir.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  endDate?: string;
}

export class ReportQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: Currency, description: 'Verilmezse tüm para birimleri ayrı ayrı' })
  @IsOptional()
  @Transform(upper)
  @IsEnum(Currency)
  currency?: Currency;
}

export class PeriodicReportQueryDto extends ReportQueryDto {
  @ApiPropertyOptional({
    enum: ReportPeriod,
    default: ReportPeriod.DAILY,
    description:
      'Tarih verilmezse varsayılan aralık: daily -> son 30 gün, weekly -> son 12 hafta, ' +
      'monthly -> son 12 ay. Bir raporda en fazla 366 dönem olabilir.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsEnum(ReportPeriod)
  period: ReportPeriod = ReportPeriod.DAILY;

  @ApiPropertyOptional({ format: 'uuid', description: 'Sadece bu hesabın işlemleri' })
  @IsOptional()
  @IsUUID()
  accountId?: string;
}

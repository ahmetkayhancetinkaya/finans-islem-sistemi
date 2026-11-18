import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountStatus, Currency, TransactionType } from '@prisma/client';
import { ReportPeriod } from '../domain/period-buckets';

// Tüm tutarlar hassasiyet kaybı olmaması için string döner.

export class ReportRangeDto {
  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Dahil. Boşsa başlangıç sınırı yok.',
  })
  from: Date | null;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Hariç. Boşsa bitiş sınırı yok.',
  })
  to: Date | null;
}

export class VolumeDto {
  @ApiProperty({ example: 42 })
  count: number;

  @ApiProperty({ example: '15250.00' })
  total: string;
}

export class StatusCountsDto {
  @ApiProperty({ example: 120 })
  total: number;

  @ApiProperty({ example: 112 })
  success: number;

  @ApiProperty({ example: 7 })
  failed: number;

  @ApiProperty({ example: 1 })
  pending: number;
}

// ---------------------------------------------------------------- özet

export class CurrencySummaryDto {
  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiProperty({ example: '50000.00', description: 'Sisteme giren para (başarılı yüklemeler)' })
  totalInflow: string;

  @ApiProperty({ example: '12000.00', description: 'Sistemden çıkan para (başarılı çekimler)' })
  totalOutflow: string;

  @ApiProperty({ example: '38000.00', description: 'Giriş - çıkış' })
  netFlow: string;

  @ApiProperty({ type: VolumeDto })
  deposit: VolumeDto;

  @ApiProperty({ type: VolumeDto })
  withdrawal: VolumeDto;

  @ApiProperty({ type: VolumeDto, description: 'Hesaplar arası transferler (sistem içi hareket)' })
  transfer: VolumeDto;
}

export class SummaryReportDto {
  @ApiProperty({ type: ReportRangeDto })
  range: ReportRangeDto;

  @ApiProperty({ type: [CurrencySummaryDto] })
  byCurrency: CurrencySummaryDto[];

  @ApiProperty({ type: StatusCountsDto, description: 'Tüm durumlardaki işlem sayıları' })
  transactionCounts: StatusCountsDto;
}

// ---------------------------------------------------------------- istatistik

export class TypeStatsDto extends StatusCountsDto {
  @ApiProperty({ enum: TransactionType })
  type: TransactionType;

  @ApiPropertyOptional({
    type: String,
    example: '93.33',
    nullable: true,
    description: 'Başarılı / (başarılı + başarısız) yüzdesi. Sonuçlanmış işlem yoksa boş.',
  })
  successRate: string | null;
}

export class FailureReasonDto {
  @ApiProperty({ example: 'INSUFFICIENT_BALANCE' })
  code: string;

  @ApiProperty({ example: 5 })
  count: number;
}

export class TransactionStatsDto extends StatusCountsDto {
  @ApiProperty({ type: ReportRangeDto })
  range: ReportRangeDto;

  @ApiPropertyOptional({ type: String, example: '94.12', nullable: true })
  successRate: string | null;

  @ApiProperty({ type: [TypeStatsDto] })
  byType: TypeStatsDto[];

  @ApiProperty({ type: [FailureReasonDto], description: 'En sık başarısızlık sebepleri' })
  failureReasons: FailureReasonDto[];
}

// ---------------------------------------------------------------- dönemsel

export class PeriodBucketDto {
  @ApiProperty({ example: '2026-11-17T00:00:00.000Z', description: 'Dönem başlangıcı (UTC)' })
  periodStart: Date;

  @ApiProperty({ type: VolumeDto })
  deposit: VolumeDto;

  @ApiProperty({ type: VolumeDto })
  withdrawal: VolumeDto;

  @ApiProperty({ type: VolumeDto })
  transfer: VolumeDto;

  @ApiProperty({ example: 25 })
  successCount: number;

  @ApiProperty({ example: 2 })
  failedCount: number;

  @ApiProperty({ example: 27, description: 'Tüm durumlar dahil' })
  totalCount: number;
}

export class CurrencySeriesDto {
  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiProperty({ type: [PeriodBucketDto] })
  buckets: PeriodBucketDto[];
}

export class PeriodicReportDto {
  @ApiProperty({ enum: ReportPeriod })
  period: ReportPeriod;

  @ApiProperty({ type: ReportRangeDto })
  range: ReportRangeDto;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  accountId: string | null;

  @ApiProperty({ type: [CurrencySeriesDto] })
  series: CurrencySeriesDto[];
}

// ---------------------------------------------------------------- hesap raporu

export class AccountInfoDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'TR129999900000000000000123' })
  accountNumber: string;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiProperty({ enum: AccountStatus })
  status: AccountStatus;
}

export class AccountMovementsDto {
  @ApiProperty({ type: VolumeDto })
  deposit: VolumeDto;

  @ApiProperty({ type: VolumeDto })
  withdrawal: VolumeDto;

  @ApiProperty({ type: VolumeDto })
  transferIn: VolumeDto;

  @ApiProperty({ type: VolumeDto })
  transferOut: VolumeDto;
}

export class AccountReportDto {
  @ApiProperty({ type: AccountInfoDto })
  account: AccountInfoDto;

  @ApiProperty({ type: ReportRangeDto })
  range: ReportRangeDto;

  @ApiProperty({ example: '1000.00', description: 'Dönem başı bakiye' })
  openingBalance: string;

  @ApiProperty({ example: '2500.00' })
  totalIn: string;

  @ApiProperty({ example: '750.00' })
  totalOut: string;

  @ApiProperty({ example: '1750.00', description: 'Giriş - çıkış' })
  netChange: string;

  @ApiProperty({ example: '2750.00', description: 'Dönem sonu bakiye = başı + net değişim' })
  closingBalance: string;

  @ApiProperty({ type: AccountMovementsDto })
  movements: AccountMovementsDto;

  @ApiProperty({ type: StatusCountsDto })
  transactionCounts: StatusCountsDto;

  @ApiProperty({
    description:
      'Mutabakat: hesabın güncel bakiyesi, tüm ledger hareketlerinin toplamına eşit mi? ' +
      'false ise veri tutarsızlığı vardır ve incelenmelidir.',
  })
  reconciled: boolean;
}

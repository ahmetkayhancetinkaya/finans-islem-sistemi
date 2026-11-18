import { Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import {
  Currency,
  EntryDirection,
  Prisma,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { AccountsService } from '../accounts/accounts.service';
import { ValidationException } from '../common/exceptions/business.exception';
import { DateRange, parseDateRange, toPrismaDateFilter } from '../common/utils/date-range';
import { formatMoney } from '../common/utils/money';
import { PrismaService } from '../prisma/prisma.service';
import { defaultRange, generateBuckets, MAX_BUCKETS, PG_TRUNC_UNIT } from './domain/period-buckets';
import { PeriodicReportQueryDto, DateRangeQueryDto, ReportQueryDto } from './dto/report-query.dto';
import {
  AccountReportDto,
  CurrencySummaryDto,
  PeriodBucketDto,
  PeriodicReportDto,
  ReportRangeDto,
  StatusCountsDto,
  SummaryReportDto,
  TransactionStatsDto,
  TypeStatsDto,
  VolumeDto,
} from './dto/report-response.dto';

const ZERO = new Prisma.Decimal(0);

/**
 * Raporlar birden fazla sorgudan oluşur. REPEATABLE READ izolasyonu, tüm sorguların
 * veritabanının aynı anki görüntüsünü (snapshot) okumasını sağlar: rapor hazırlanırken
 * yeni bir işlem tamamlansa bile toplamlar birbiriyle tutarlı kalır.
 */
const SNAPSHOT = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };

/** Dönemsel rapor sorgusunun ham satırı (COUNT -> bigint, SUM -> Decimal). */
interface PeriodicRow {
  bucket: Date;
  currency: Currency;
  deposit_count: bigint;
  deposit_total: Prisma.Decimal;
  withdrawal_count: bigint;
  withdrawal_total: Prisma.Decimal;
  transfer_count: bigint;
  transfer_total: Prisma.Decimal;
  success_count: bigint;
  failed_count: bigint;
  total_count: bigint;
}

interface MovementRow {
  type: TransactionType;
  direction: EntryDirection;
  count: bigint;
  total: Prisma.Decimal;
}

@Traced()
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountsService,
  ) {}

  /** Toplam para girişi/çıkışı ve işlem hacimleri (para birimi bazında). */
  async getSummary(query: ReportQueryDto): Promise<SummaryReportDto> {
    const range = parseDateRange(query.startDate, query.endDate);
    const where: Prisma.TransactionWhereInput = {
      createdAt: toPrismaDateFilter(range),
      currency: query.currency,
    };

    const [volumes, statuses] = await this.prisma.$transaction(
      async (tx) => [
        await tx.transaction.groupBy({
          by: ['currency', 'type'],
          where: { ...where, status: TransactionStatus.SUCCESS },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        await tx.transaction.groupBy({ by: ['status'], where, _count: { _all: true } }),
      ],
      SNAPSHOT,
    );

    const currencies = [...new Set(volumes.map((v) => v.currency))].sort();
    const byCurrency = currencies.map((currency): CurrencySummaryDto => {
      const volumeOf = (type: TransactionType) => {
        const row = volumes.find((v) => v.currency === currency && v.type === type);
        return { count: row?._count._all ?? 0, total: row?._sum.amount ?? ZERO };
      };
      const deposit = volumeOf(TransactionType.DEPOSIT);
      const withdrawal = volumeOf(TransactionType.WITHDRAWAL);
      const transfer = volumeOf(TransactionType.TRANSFER);

      return {
        currency,
        totalInflow: formatMoney(deposit.total),
        totalOutflow: formatMoney(withdrawal.total),
        netFlow: formatMoney(deposit.total.minus(withdrawal.total)),
        deposit: toVolume(deposit.count, deposit.total),
        withdrawal: toVolume(withdrawal.count, withdrawal.total),
        transfer: toVolume(transfer.count, transfer.total),
      };
    });

    return {
      range: toRangeDto(range),
      byCurrency,
      transactionCounts: toStatusCounts(
        statuses.map((s) => ({ status: s.status, count: s._count._all })),
      ),
    };
  }

  /** Başarılı / başarısız işlem istatistikleri ve başarısızlık sebepleri. */
  async getTransactionStats(query: ReportQueryDto): Promise<TransactionStatsDto> {
    const range = parseDateRange(query.startDate, query.endDate);
    const where: Prisma.TransactionWhereInput = {
      createdAt: toPrismaDateFilter(range),
      currency: query.currency,
    };

    const [byTypeStatus, failures] = await this.prisma.$transaction(
      async (tx) => [
        await tx.transaction.groupBy({ by: ['type', 'status'], where, _count: { _all: true } }),
        await tx.transaction.groupBy({
          by: ['failureCode'],
          where: { ...where, status: TransactionStatus.FAILED },
          _count: { _all: true },
        }),
      ],
      SNAPSHOT,
    );

    const rows = byTypeStatus.map((r) => ({
      type: r.type,
      status: r.status,
      count: r._count._all,
    }));
    const overall = toStatusCounts(rows);

    const byType = Object.values(TransactionType).map((type): TypeStatsDto => {
      const counts = toStatusCounts(rows.filter((r) => r.type === type));
      return { type, ...counts, successRate: successRate(counts) };
    });

    const failureReasons = failures
      .map((f) => ({ code: f.failureCode ?? 'UNKNOWN', count: f._count._all }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));

    return {
      range: toRangeDto(range),
      ...overall,
      successRate: successRate(overall),
      byType,
      failureReasons,
    };
  }

  /** Günlük / haftalık / aylık işlem raporu. Boş dönemler sıfır değerlerle döner. */
  async getPeriodicReport(query: PeriodicReportQueryDto): Promise<PeriodicReportDto> {
    const userRange = parseDateRange(query.startDate, query.endDate);
    const fallback = defaultRange(query.period, new Date());
    const from = userRange.from ?? fallback.from;
    const to = userRange.to ?? fallback.to;

    if (from >= to) throw new ValidationException("startDate, endDate'ten önce olmalı");

    const buckets = generateBuckets(from, to, query.period);
    if (buckets.length > MAX_BUCKETS) {
      throw new ValidationException(
        `Bir raporda en fazla ${MAX_BUCKETS} dönem olabilir; aralığı daraltın veya daha büyük bir dönem seçin`,
      );
    }

    if (query.accountId) await this.accountsService.getOrThrow(query.accountId);

    const currencyFilter = query.currency
      ? Prisma.sql`AND t.currency = ${query.currency}::currency`
      : Prisma.empty;
    const accountFilter = query.accountId
      ? Prisma.sql`AND (t.source_account_id = ${query.accountId}::uuid OR t.target_account_id = ${query.accountId}::uuid)`
      : Prisma.empty;

    // Tek sorguda: her dönem ve para birimi için tür bazında hacim ve durum bazında sayılar.
    // Tutarlar sadece başarılı işlemlerden toplanır; sayılar tüm durumları içerir.
    // date_trunc(... AT TIME ZONE 'UTC') saat dilimsiz döner; Prisma bunu UTC olarak okur.
    const rows = await this.prisma.$queryRaw<PeriodicRow[]>`
      SELECT
        date_trunc(${PG_TRUNC_UNIT[query.period]}, t.created_at AT TIME ZONE 'UTC') AS bucket,
        t.currency::text AS currency,
        COUNT(*) FILTER (WHERE t.status = 'SUCCESS' AND t.type = 'DEPOSIT')                     AS deposit_count,
        COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'SUCCESS' AND t.type = 'DEPOSIT'), 0)    AS deposit_total,
        COUNT(*) FILTER (WHERE t.status = 'SUCCESS' AND t.type = 'WITHDRAWAL')                  AS withdrawal_count,
        COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'SUCCESS' AND t.type = 'WITHDRAWAL'), 0) AS withdrawal_total,
        COUNT(*) FILTER (WHERE t.status = 'SUCCESS' AND t.type = 'TRANSFER')                    AS transfer_count,
        COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'SUCCESS' AND t.type = 'TRANSFER'), 0)   AS transfer_total,
        COUNT(*) FILTER (WHERE t.status = 'SUCCESS') AS success_count,
        COUNT(*) FILTER (WHERE t.status = 'FAILED')  AS failed_count,
        COUNT(*)                                     AS total_count
      FROM transactions t
      WHERE t.created_at >= ${from} AND t.created_at < ${to}
        ${currencyFilter}
        ${accountFilter}
      GROUP BY 1, 2
      ORDER BY 1, 2`;

    const byKey = new Map(rows.map((r) => [`${r.currency}|${r.bucket.toISOString()}`, r]));
    const currencies = new Set(rows.map((r) => r.currency));
    if (query.currency) currencies.add(query.currency);

    const series = [...currencies].sort().map((currency) => ({
      currency,
      buckets: buckets.map((start) =>
        toBucket(start, byKey.get(`${currency}|${start.toISOString()}`)),
      ),
    }));

    return {
      period: query.period,
      range: { from, to },
      accountId: query.accountId ?? null,
      series,
    };
  }

  /**
   * Hesap bazlı finansal hareket raporu (hesap ekstresi özeti).
   * Bakiyeler ledger'dan hesaplanır: dönem başı bakiye = başlangıçtan önceki tüm hareketlerin
   * toplamı. Kayıt sırasına güvenmek yerine toplamı almak, aynı milisaniyedeki kayıtlarda bile
   * kesin sonuç verir.
   */
  async getAccountReport(accountId: string, query: DateRangeQueryDto): Promise<AccountReportDto> {
    const account = await this.accountsService.getOrThrow(accountId);
    const range = parseDateRange(query.startDate, query.endDate);

    const fromSql = range.from ? Prisma.sql`AND le.created_at >= ${range.from}` : Prisma.empty;
    const toSql = range.to ? Prisma.sql`AND le.created_at < ${range.to}` : Prisma.empty;

    const result = await this.prisma.$transaction(async (tx) => {
      const movements = await tx.$queryRaw<MovementRow[]>`
        SELECT t.type::text AS type, le.direction::text AS direction,
               COUNT(*) AS count, COALESCE(SUM(le.amount), 0) AS total
        FROM ledger_entries le
        JOIN transactions t ON t.id = le.transaction_id
        WHERE le.account_id = ${accountId}::uuid ${fromSql} ${toSql}
        GROUP BY 1, 2`;

      const before = range.from
        ? await tx.ledgerEntry.groupBy({
            by: ['direction'],
            where: { accountId, createdAt: { lt: range.from } },
            _sum: { amount: true },
          })
        : [];

      const allTime = await tx.ledgerEntry.groupBy({
        by: ['direction'],
        where: { accountId },
        _sum: { amount: true },
      });

      const statuses = await tx.transaction.groupBy({
        by: ['status'],
        where: {
          OR: [{ sourceAccountId: accountId }, { targetAccountId: accountId }],
          createdAt: toPrismaDateFilter(range),
        },
        _count: { _all: true },
      });

      // Mutabakat için güncel bakiye de aynı snapshot'tan okunur.
      const current = await tx.account.findUniqueOrThrow({
        where: { id: accountId },
        select: { balance: true },
      });

      return { movements, before, allTime, statuses, balance: current.balance };
    }, SNAPSHOT);

    const volume = (type: TransactionType, direction: EntryDirection) => {
      const row = result.movements.find((m) => m.type === type && m.direction === direction);
      return { count: Number(row?.count ?? 0), total: new Prisma.Decimal(row?.total ?? 0) };
    };
    const deposit = volume(TransactionType.DEPOSIT, EntryDirection.CREDIT);
    const transferIn = volume(TransactionType.TRANSFER, EntryDirection.CREDIT);
    const withdrawal = volume(TransactionType.WITHDRAWAL, EntryDirection.DEBIT);
    const transferOut = volume(TransactionType.TRANSFER, EntryDirection.DEBIT);

    const totalIn = deposit.total.plus(transferIn.total);
    const totalOut = withdrawal.total.plus(transferOut.total);
    const openingBalance = netOf(result.before);
    const netChange = totalIn.minus(totalOut);

    return {
      account: {
        id: account.id,
        accountNumber: account.accountNumber,
        currency: account.currency,
        status: account.status,
      },
      range: toRangeDto(range),
      openingBalance: formatMoney(openingBalance),
      totalIn: formatMoney(totalIn),
      totalOut: formatMoney(totalOut),
      netChange: formatMoney(netChange),
      closingBalance: formatMoney(openingBalance.plus(netChange)),
      movements: {
        deposit: toVolume(deposit.count, deposit.total),
        withdrawal: toVolume(withdrawal.count, withdrawal.total),
        transferIn: toVolume(transferIn.count, transferIn.total),
        transferOut: toVolume(transferOut.count, transferOut.total),
      },
      transactionCounts: toStatusCounts(
        result.statuses.map((s) => ({ status: s.status, count: s._count._all })),
      ),
      reconciled: new Prisma.Decimal(result.balance).equals(netOf(result.allTime)),
    };
  }
}

// ------------------------------------------------------------------ yardımcılar

function toVolume(count: number, total: Prisma.Decimal | number): VolumeDto {
  return { count, total: formatMoney(total) };
}

function toRangeDto(range: DateRange): ReportRangeDto {
  return { from: range.from ?? null, to: range.to ?? null };
}

function toStatusCounts(rows: { status: TransactionStatus; count: number }[]): StatusCountsDto {
  const sum = (status?: TransactionStatus) =>
    rows.filter((r) => !status || r.status === status).reduce((acc, r) => acc + r.count, 0);
  return {
    total: sum(),
    success: sum(TransactionStatus.SUCCESS),
    failed: sum(TransactionStatus.FAILED),
    pending: sum(TransactionStatus.PENDING),
  };
}

/** Başarı oranı: beklemedeki işlemler henüz sonuçlanmadığı için hesaba katılmaz. */
export function successRate(counts: StatusCountsDto): string | null {
  const completed = counts.success + counts.failed;
  if (completed === 0) return null;
  return new Prisma.Decimal(counts.success).div(completed).times(100).toFixed(2);
}

function netOf(
  groups: { direction: EntryDirection; _sum: { amount: Prisma.Decimal | null } }[],
): Prisma.Decimal {
  return groups.reduce((acc, g) => {
    const amount = g._sum.amount ?? ZERO;
    return g.direction === EntryDirection.CREDIT ? acc.plus(amount) : acc.minus(amount);
  }, ZERO);
}

function toBucket(start: Date, row?: PeriodicRow): PeriodBucketDto {
  const n = (v?: bigint) => Number(v ?? 0);
  return {
    periodStart: start,
    deposit: toVolume(n(row?.deposit_count), new Prisma.Decimal(row?.deposit_total ?? 0)),
    withdrawal: toVolume(n(row?.withdrawal_count), new Prisma.Decimal(row?.withdrawal_total ?? 0)),
    transfer: toVolume(n(row?.transfer_count), new Prisma.Decimal(row?.transfer_total ?? 0)),
    successCount: n(row?.success_count),
    failedCount: n(row?.failed_count),
    totalCount: n(row?.total_count),
  };
}

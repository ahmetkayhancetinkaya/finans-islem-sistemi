import { DAY_MS } from '../../common/utils/date-range';

export enum ReportPeriod {
  DAILY = 'daily',
  WEEKLY = 'weekly',
  MONTHLY = 'monthly',
}

/** PostgreSQL date_trunc birimleri. Haftalar ISO 8601'e göre pazartesi başlar. */
export const PG_TRUNC_UNIT: Record<ReportPeriod, string> = {
  [ReportPeriod.DAILY]: 'day',
  [ReportPeriod.WEEKLY]: 'week',
  [ReportPeriod.MONTHLY]: 'month',
};

/** Tek bir raporda en fazla kaç dönem olabilir (ör. günlük raporda ~1 yıl). */
export const MAX_BUCKETS = 366;

/** Tarihi, içinde bulunduğu dönemin başlangıcına (UTC) yuvarlar. date_trunc'ın JS karşılığı. */
export function truncateUtc(date: Date, period: ReportPeriod): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();

  if (period === ReportPeriod.MONTHLY) return new Date(Date.UTC(y, m, 1));

  const day = new Date(Date.UTC(y, m, date.getUTCDate()));
  if (period === ReportPeriod.DAILY) return day;

  const daysSinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - daysSinceMonday * DAY_MS);
}

export function nextBucket(bucketStart: Date, period: ReportPeriod): Date {
  switch (period) {
    case ReportPeriod.DAILY:
      return new Date(bucketStart.getTime() + DAY_MS);
    case ReportPeriod.WEEKLY:
      return new Date(bucketStart.getTime() + 7 * DAY_MS);
    case ReportPeriod.MONTHLY:
      return new Date(Date.UTC(bucketStart.getUTCFullYear(), bucketStart.getUTCMonth() + 1, 1));
  }
}

/**
 * [from, to) aralığını kapsayan tüm dönem başlangıçlarını üretir. Hiç işlem olmayan
 * dönemler de listede yer alır: grafik çizen istemci boşlukları kendisi doldurmak zorunda kalmaz.
 */
export function generateBuckets(from: Date, to: Date, period: ReportPeriod): Date[] {
  const buckets: Date[] = [];
  for (let cur = truncateUtc(from, period); cur < to; cur = nextBucket(cur, period)) {
    buckets.push(cur);
    if (buckets.length > MAX_BUCKETS) break; // çağıran taraf limiti kontrol eder
  }
  return buckets;
}

/** Tarih verilmezse varsayılan aralık: son 30 gün / 12 hafta / 12 ay (içinde bulunulan dahil). */
export function defaultRange(period: ReportPeriod, now: Date): { from: Date; to: Date } {
  const current = truncateUtc(now, period);
  const to = nextBucket(current, period);

  switch (period) {
    case ReportPeriod.DAILY:
      return { from: new Date(current.getTime() - 29 * DAY_MS), to };
    case ReportPeriod.WEEKLY:
      return { from: new Date(current.getTime() - 11 * 7 * DAY_MS), to };
    case ReportPeriod.MONTHLY:
      return {
        from: new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 11, 1)),
        to,
      };
  }
}

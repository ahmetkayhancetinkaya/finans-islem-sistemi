import {
  defaultRange,
  generateBuckets,
  nextBucket,
  ReportPeriod,
  truncateUtc,
} from './period-buckets';

const d = (iso: string) => new Date(iso);
const iso = (dates: Date[]) => dates.map((x) => x.toISOString().slice(0, 10));

describe('Dönem dilimleri', () => {
  describe('truncateUtc', () => {
    // 18 Kasım 2026 bir çarşamba.
    const wednesday = d('2026-11-18T22:45:10Z');

    it('günlük: UTC gün başı', () => {
      expect(truncateUtc(wednesday, ReportPeriod.DAILY)).toEqual(d('2026-11-18T00:00:00Z'));
    });

    it('haftalık: o haftanın pazartesisi (ISO 8601)', () => {
      expect(truncateUtc(wednesday, ReportPeriod.WEEKLY)).toEqual(d('2026-11-16T00:00:00Z'));
    });

    it('haftalık: pazar günü önceki pazartesiye yuvarlanır', () => {
      expect(truncateUtc(d('2026-11-22T10:00:00Z'), ReportPeriod.WEEKLY)).toEqual(
        d('2026-11-16T00:00:00Z'),
      );
    });

    it('aylık: ayın ilk günü', () => {
      expect(truncateUtc(wednesday, ReportPeriod.MONTHLY)).toEqual(d('2026-11-01T00:00:00Z'));
    });
  });

  it('aylık sonraki dönem ay uzunluğundan bağımsızdır (ocak -> şubat -> mart)', () => {
    expect(nextBucket(d('2027-01-01T00:00:00Z'), ReportPeriod.MONTHLY)).toEqual(
      d('2027-02-01T00:00:00Z'),
    );
    expect(nextBucket(d('2027-02-01T00:00:00Z'), ReportPeriod.MONTHLY)).toEqual(
      d('2027-03-01T00:00:00Z'),
    );
  });

  describe('generateBuckets', () => {
    it('günlük: aralıktaki her gün, bitiş hariç', () => {
      const buckets = generateBuckets(
        d('2026-11-28T00:00:00Z'),
        d('2026-12-02T00:00:00Z'),
        ReportPeriod.DAILY,
      );
      expect(iso(buckets)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
    });

    it('gün ortasında başlayan aralık, o günün dilimini de içerir', () => {
      const buckets = generateBuckets(
        d('2026-11-28T15:00:00Z'),
        d('2026-11-29T00:00:00Z'),
        ReportPeriod.DAILY,
      );
      expect(iso(buckets)).toEqual(['2026-11-28']);
    });

    it('haftalık: yıl sınırını geçen haftalar', () => {
      const buckets = generateBuckets(
        d('2026-12-20T00:00:00Z'),
        d('2027-01-10T00:00:00Z'),
        ReportPeriod.WEEKLY,
      );
      expect(iso(buckets)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04']);
    });

    it('aylık: yıl sınırını geçen aylar', () => {
      const buckets = generateBuckets(
        d('2026-11-15T00:00:00Z'),
        d('2027-02-01T00:00:00Z'),
        ReportPeriod.MONTHLY,
      );
      expect(iso(buckets)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
    });
  });

  describe('defaultRange', () => {
    const now = d('2026-11-18T10:00:00Z');

    it('günlük: bugün dahil son 30 gün', () => {
      const { from, to } = defaultRange(ReportPeriod.DAILY, now);
      expect(generateBuckets(from, to, ReportPeriod.DAILY)).toHaveLength(30);
      expect(to).toEqual(d('2026-11-19T00:00:00Z'));
    });

    it('haftalık: bu hafta dahil son 12 hafta', () => {
      const { from, to } = defaultRange(ReportPeriod.WEEKLY, now);
      expect(generateBuckets(from, to, ReportPeriod.WEEKLY)).toHaveLength(12);
    });

    it('aylık: bu ay dahil son 12 ay', () => {
      const { from, to } = defaultRange(ReportPeriod.MONTHLY, now);
      expect(from).toEqual(d('2025-12-01T00:00:00Z'));
      expect(to).toEqual(d('2026-12-01T00:00:00Z'));
      expect(generateBuckets(from, to, ReportPeriod.MONTHLY)).toHaveLength(12);
    });
  });
});

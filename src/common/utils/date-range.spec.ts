import { ErrorCode } from '../exceptions/error-codes';
import { parseDateRange, toPrismaDateFilter } from './date-range';

describe('parseDateRange', () => {
  it('sınır yoksa boş aralık ve filtre yok', () => {
    expect(parseDateRange()).toEqual({ from: undefined, to: undefined });
    expect(toPrismaDateFilter({})).toBeUndefined();
  });

  it('sadece tarih verilen bitiş, o günün tamamını kapsar', () => {
    expect(parseDateRange('2026-11-01', '2026-11-30')).toEqual({
      from: new Date('2026-11-01T00:00:00Z'),
      to: new Date('2026-12-01T00:00:00Z'),
    });
  });

  it('tarih-saat verilen bitiş o anı dahil eder (+1 ms, hariç)', () => {
    expect(parseDateRange(undefined, '2026-11-30T15:30:00Z').to).toEqual(
      new Date('2026-11-30T15:30:00.001Z'),
    );
  });

  it('saat dilimi olmayan değeri UTC, olanı kendi diliminde yorumlar', () => {
    expect(parseDateRange('2026-11-01T09:00:00').from).toEqual(new Date('2026-11-01T09:00:00Z'));
    expect(parseDateRange('2026-11-01T12:00:00+03:00').from).toEqual(
      new Date('2026-11-01T09:00:00Z'),
    );
  });

  it('ay sonunu ve artık yılı doğru geçer', () => {
    expect(parseDateRange(undefined, '2028-02-29').to).toEqual(new Date('2028-03-01T00:00:00Z'));
    expect(parseDateRange(undefined, '2026-12-31').to).toEqual(new Date('2027-01-01T00:00:00Z'));
  });

  it('başlangıç bitişten sonraysa VALIDATION_ERROR', () => {
    expect(() => parseDateRange('2026-12-01', '2026-11-01')).toThrow(
      expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }),
    );
  });

  it('Prisma filtresi gte (dahil) ve lt (hariç) kullanır', () => {
    const range = parseDateRange('2026-11-01', '2026-11-01');
    expect(toPrismaDateFilter(range)).toEqual({
      gte: new Date('2026-11-01T00:00:00Z'),
      lt: new Date('2026-11-02T00:00:00Z'),
    });
  });
});

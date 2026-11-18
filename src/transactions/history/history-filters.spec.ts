import { Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import { ErrorCode } from '../../common/exceptions/error-codes';
import {
  TransactionDirection,
  TransactionHistoryQueryDto,
} from './dto/transaction-history-query.dto';
import { buildHistoryOrderBy, buildHistoryWhere } from './history-filters';

const ACC = '0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111';

const q = (overrides: Partial<TransactionHistoryQueryDto> = {}): TransactionHistoryQueryDto =>
  Object.assign(new TransactionHistoryQueryDto(), overrides);

/** AND dizisinden belirli bir alanın filtresini bulur. */
const pick = (where: Prisma.TransactionWhereInput, key: string) =>
  (where.AND as Prisma.TransactionWhereInput[]).find((c) => key in c)?.[
    key as keyof Prisma.TransactionWhereInput
  ];

describe('buildHistoryWhere', () => {
  it('filtre yoksa hesabın gelen ve giden tüm işlemlerini getirir', () => {
    const where = buildHistoryWhere(ACC, q());

    expect(where.AND).toEqual([{ OR: [{ sourceAccountId: ACC }, { targetAccountId: ACC }] }]);
  });

  it('direction=IN sadece hesaba gelenleri, OUT sadece çıkanları getirir', () => {
    expect(buildHistoryWhere(ACC, q({ direction: TransactionDirection.IN })).AND).toEqual([
      { targetAccountId: ACC },
    ]);
    expect(buildHistoryWhere(ACC, q({ direction: TransactionDirection.OUT })).AND).toEqual([
      { sourceAccountId: ACC },
    ]);
  });

  describe('tarih aralığı', () => {
    it('sadece tarih verilen bitiş gününün tamamını kapsar (UTC)', () => {
      const where = buildHistoryWhere(ACC, q({ startDate: '2026-11-01', endDate: '2026-11-30' }));

      expect(pick(where, 'createdAt')).toEqual({
        gte: new Date('2026-11-01T00:00:00.000Z'),
        lt: new Date('2026-12-01T00:00:00.000Z'),
      });
    });

    it('tarih-saat verilirse tam o ana kadar (dahil) filtreler', () => {
      const where = buildHistoryWhere(ACC, q({ endDate: '2026-11-30T15:30:00Z' }));
      expect(pick(where, 'createdAt')).toEqual({ lt: new Date('2026-11-30T15:30:00.001Z') });
    });

    it('saat dilimi verilmemiş tarih-saati UTC kabul eder', () => {
      const where = buildHistoryWhere(ACC, q({ startDate: '2026-11-01T09:00:00' }));
      expect(pick(where, 'createdAt')).toEqual({ gte: new Date('2026-11-01T09:00:00Z') });
    });

    it('aynı gün başlangıç ve bitiş geçerlidir', () => {
      expect(() =>
        buildHistoryWhere(ACC, q({ startDate: '2026-11-18', endDate: '2026-11-18' })),
      ).not.toThrow();
    });

    it('aynı tarih-saat başlangıç ve bitiş olarak geçerlidir (tek an)', () => {
      expect(() =>
        buildHistoryWhere(
          ACC,
          q({ startDate: '2026-11-18T10:00:00Z', endDate: '2026-11-18T10:00:00Z' }),
        ),
      ).not.toThrow();
    });

    it('başlangıç bitişten sonraysa 400 VALIDATION_ERROR', () => {
      expect(() =>
        buildHistoryWhere(ACC, q({ startDate: '2026-12-01', endDate: '2026-11-01' })),
      ).toThrow(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
    });
  });

  describe('tutar aralığı', () => {
    it('min ve max dahil olacak şekilde Decimal ile filtreler', () => {
      const where = buildHistoryWhere(ACC, q({ minAmount: '100', maxAmount: '250.50' }));
      const amount = pick(where, 'amount') as Prisma.DecimalFilter;

      expect(new Prisma.Decimal(amount.gte as Prisma.Decimal).toString()).toBe('100');
      expect(new Prisma.Decimal(amount.lte as Prisma.Decimal).toString()).toBe('250.5');
    });

    it("min, max'tan büyükse 400 VALIDATION_ERROR", () => {
      expect(() => buildHistoryWhere(ACC, q({ minAmount: '500', maxAmount: '100' }))).toThrow(
        expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }),
      );
    });
  });

  it('birden fazla tür ve durumu IN filtresiyle uygular', () => {
    const where = buildHistoryWhere(
      ACC,
      q({
        type: [TransactionType.DEPOSIT, TransactionType.TRANSFER],
        status: [TransactionStatus.FAILED],
      }),
    );

    expect(pick(where, 'type')).toEqual({ in: ['DEPOSIT', 'TRANSFER'] });
    expect(pick(where, 'status')).toEqual({ in: ['FAILED'] });
  });

  it('tüm filtreler birlikte AND ile birleşir', () => {
    const where = buildHistoryWhere(
      ACC,
      q({
        direction: TransactionDirection.OUT,
        startDate: '2026-11-01',
        minAmount: '10',
        type: [TransactionType.WITHDRAWAL],
        status: [TransactionStatus.SUCCESS],
      }),
    );
    expect(where.AND).toHaveLength(5);
  });
});

describe('buildHistoryOrderBy', () => {
  it('varsayılan olarak en yeni önce, eşitlikte id ile sıralar', () => {
    expect(buildHistoryOrderBy(q())).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
  });

  it('tutara göre artan sıralama', () => {
    expect(buildHistoryOrderBy(q({ sortBy: 'amount', sortOrder: 'asc' }))).toEqual([
      { amount: 'asc' },
      { id: 'asc' },
    ]);
  });
});

import {
  AccountStatus,
  Currency,
  EntryDirection,
  Prisma,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { AccountsService } from '../accounts/accounts.service';
import { ResourceNotFoundException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { ReportPeriod } from './domain/period-buckets';
import { PeriodicReportQueryDto } from './dto/report-query.dto';
import { ReportsService, successRate } from './reports.service';

const ACC = '00000000-0000-4000-8000-0000000000aa';
const D = (v: string | number) => new Prisma.Decimal(v);

const sumGroup = (direction: EntryDirection, amount: string) => ({
  direction,
  _sum: { amount: D(amount) },
});

describe('ReportsService', () => {
  let tx: {
    transaction: { groupBy: jest.Mock };
    ledgerEntry: { groupBy: jest.Mock };
    account: { findUniqueOrThrow: jest.Mock };
    $queryRaw: jest.Mock;
  };
  let prisma: typeof tx & { $transaction: jest.Mock };
  let accounts: { getOrThrow: jest.Mock };
  let service: ReportsService;

  beforeEach(() => {
    tx = {
      transaction: { groupBy: jest.fn().mockResolvedValue([]) },
      ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
      account: { findUniqueOrThrow: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    prisma = { ...tx, $transaction: jest.fn((fn) => fn(tx)) };
    accounts = {
      getOrThrow: jest.fn().mockResolvedValue({
        id: ACC,
        accountNumber: 'TR330006100519786457841326',
        currency: Currency.TRY,
        status: AccountStatus.ACTIVE,
      }),
    };
    service = new ReportsService(
      prisma as unknown as PrismaService,
      accounts as unknown as AccountsService,
    );
  });

  describe('getSummary', () => {
    it('para birimi bazında giriş, çıkış ve net akışı hesaplar', async () => {
      tx.transaction.groupBy
        .mockResolvedValueOnce([
          { currency: 'TRY', type: 'DEPOSIT', _sum: { amount: D('1000.50') }, _count: { _all: 3 } },
          {
            currency: 'TRY',
            type: 'WITHDRAWAL',
            _sum: { amount: D('200.25') },
            _count: { _all: 1 },
          },
          { currency: 'TRY', type: 'TRANSFER', _sum: { amount: D('300') }, _count: { _all: 2 } },
          { currency: 'USD', type: 'DEPOSIT', _sum: { amount: D('50') }, _count: { _all: 1 } },
        ])
        .mockResolvedValueOnce([
          { status: 'SUCCESS', _count: { _all: 7 } },
          { status: 'FAILED', _count: { _all: 2 } },
        ]);

      const report = await service.getSummary({});

      expect(report.byCurrency).toHaveLength(2);
      expect(report.byCurrency[0]).toMatchObject({
        currency: 'TRY',
        totalInflow: '1000.50',
        totalOutflow: '200.25',
        netFlow: '800.25',
        transfer: { count: 2, total: '300.00' },
      });
      expect(report.byCurrency[1]).toMatchObject({
        currency: 'USD',
        totalOutflow: '0.00',
        withdrawal: { count: 0, total: '0.00' },
      });
      expect(report.transactionCounts).toEqual({ total: 9, success: 7, failed: 2, pending: 0 });
    });

    it('tutarları sadece başarılı işlemlerden toplar ve snapshot izolasyonu kullanır', async () => {
      await service.getSummary({ startDate: '2026-11-01', endDate: '2026-11-30' });

      expect(tx.transaction.groupBy.mock.calls[0][0].where).toMatchObject({
        status: 'SUCCESS',
        createdAt: { gte: new Date('2026-11-01T00:00:00Z'), lt: new Date('2026-12-01T00:00:00Z') },
      });
      expect(prisma.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: 'RepeatableRead' });
    });
  });

  describe('getTransactionStats', () => {
    it('başarı oranını ve en sık başarısızlık sebeplerini döner', async () => {
      tx.transaction.groupBy
        .mockResolvedValueOnce([
          { type: 'TRANSFER', status: 'SUCCESS', _count: { _all: 8 } },
          { type: 'TRANSFER', status: 'FAILED', _count: { _all: 2 } },
          { type: 'DEPOSIT', status: 'SUCCESS', _count: { _all: 5 } },
          { type: 'DEPOSIT', status: 'PENDING', _count: { _all: 1 } },
        ])
        .mockResolvedValueOnce([
          { failureCode: 'ACCOUNT_INACTIVE', _count: { _all: 1 } },
          { failureCode: 'INSUFFICIENT_BALANCE', _count: { _all: 3 } },
        ]);

      const stats = await service.getTransactionStats({});

      expect(stats).toMatchObject({
        total: 16,
        success: 13,
        failed: 2,
        pending: 1,
        successRate: '86.67',
      });
      const transfer = stats.byType.find((t) => t.type === TransactionType.TRANSFER)!;
      expect(transfer.successRate).toBe('80.00');
      const withdrawal = stats.byType.find((t) => t.type === TransactionType.WITHDRAWAL)!;
      expect(withdrawal).toMatchObject({ total: 0, successRate: null });
      expect(stats.failureReasons.map((f) => f.code)).toEqual([
        'INSUFFICIENT_BALANCE',
        'ACCOUNT_INACTIVE',
      ]);
    });
  });

  describe('successRate', () => {
    it('beklemedeki işlemleri hesaba katmaz', () => {
      expect(successRate({ total: 10, success: 3, failed: 1, pending: 6 })).toBe('75.00');
    });

    it('sonuçlanmış işlem yoksa null döner (0 değil)', () => {
      expect(successRate({ total: 2, success: 0, failed: 0, pending: 2 })).toBeNull();
    });
  });

  describe('getPeriodicReport', () => {
    const query = (overrides: Partial<PeriodicReportQueryDto> = {}) =>
      Object.assign(new PeriodicReportQueryDto(), overrides);

    it('boş dönemleri sıfırla doldurur', async () => {
      tx.$queryRaw.mockResolvedValue([
        {
          bucket: new Date('2026-11-02T00:00:00Z'),
          currency: 'TRY',
          deposit_count: 2n,
          deposit_total: D('150'),
          withdrawal_count: 0n,
          withdrawal_total: D(0),
          transfer_count: 1n,
          transfer_total: D('40.5'),
          success_count: 3n,
          failed_count: 1n,
          total_count: 4n,
        },
      ]);

      const report = await service.getPeriodicReport(
        query({ startDate: '2026-11-01', endDate: '2026-11-03', period: ReportPeriod.DAILY }),
      );

      const buckets = report.series[0].buckets;
      expect(buckets).toHaveLength(3);
      expect(buckets[0]).toMatchObject({ totalCount: 0, deposit: { count: 0, total: '0.00' } });
      expect(buckets[1]).toMatchObject({
        deposit: { count: 2, total: '150.00' },
        transfer: { count: 1, total: '40.50' },
        failedCount: 1,
        totalCount: 4,
      });
      expect(buckets[2].totalCount).toBe(0);
    });

    it('para birimi filtresi verilirse veri olmasa da o serinin boş halini döner', async () => {
      const report = await service.getPeriodicReport(
        query({ startDate: '2026-11-01', endDate: '2026-11-02', currency: Currency.EUR }),
      );
      expect(report.series).toEqual([
        {
          currency: 'EUR',
          buckets: expect.arrayContaining([expect.objectContaining({ totalCount: 0 })]),
        },
      ]);
    });

    it('çok fazla dönem içeren aralığı reddeder', async () => {
      await expect(
        service.getPeriodicReport(
          query({ startDate: '2020-01-01', endDate: '2026-01-01', period: ReportPeriod.DAILY }),
        ),
      ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    });

    it('olmayan hesap verilirse 404', async () => {
      accounts.getOrThrow.mockRejectedValue(
        new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı'),
      );
      await expect(service.getPeriodicReport(query({ accountId: ACC }))).rejects.toMatchObject({
        code: ErrorCode.ACCOUNT_NOT_FOUND,
      });
    });
  });

  describe('getAccountReport', () => {
    beforeEach(() => {
      // Dönem içi hareketler: 500 yükleme, 200 gelen transfer, 100 çekim, 50 giden transfer
      tx.$queryRaw.mockResolvedValue([
        { type: 'DEPOSIT', direction: 'CREDIT', count: 2n, total: D('500') },
        { type: 'TRANSFER', direction: 'CREDIT', count: 1n, total: D('200') },
        { type: 'WITHDRAWAL', direction: 'DEBIT', count: 1n, total: D('100') },
        { type: 'TRANSFER', direction: 'DEBIT', count: 1n, total: D('50') },
      ]);
      tx.ledgerEntry.groupBy
        // dönem öncesi: 1000 giriş, 300 çıkış -> açılış 700
        .mockResolvedValueOnce([
          sumGroup(EntryDirection.CREDIT, '1000'),
          sumGroup(EntryDirection.DEBIT, '300'),
        ])
        // tüm zamanlar: 1700 giriş, 450 çıkış -> 1250
        .mockResolvedValueOnce([
          sumGroup(EntryDirection.CREDIT, '1700'),
          sumGroup(EntryDirection.DEBIT, '450'),
        ]);
      tx.transaction.groupBy.mockResolvedValue([
        { status: TransactionStatus.SUCCESS, _count: { _all: 5 } },
        { status: TransactionStatus.FAILED, _count: { _all: 1 } },
      ]);
    });

    it('dönem başı + giriş - çıkış = dönem sonu', async () => {
      tx.account.findUniqueOrThrow.mockResolvedValue({ balance: D('1250') });

      const report = await service.getAccountReport(ACC, { startDate: '2026-11-01' });

      expect(report).toMatchObject({
        openingBalance: '700.00',
        totalIn: '700.00',
        totalOut: '150.00',
        netChange: '550.00',
        closingBalance: '1250.00',
        movements: {
          deposit: { count: 2, total: '500.00' },
          transferIn: { count: 1, total: '200.00' },
          withdrawal: { count: 1, total: '100.00' },
          transferOut: { count: 1, total: '50.00' },
        },
        transactionCounts: { total: 6, success: 5, failed: 1, pending: 0 },
        reconciled: true,
      });
    });

    it('güncel bakiye ledger toplamıyla uyuşmazsa reconciled=false', async () => {
      tx.account.findUniqueOrThrow.mockResolvedValue({ balance: D('1250.01') });

      const report = await service.getAccountReport(ACC, { startDate: '2026-11-01' });

      expect(report.reconciled).toBe(false);
    });

    it('başlangıç tarihi yoksa açılış bakiyesi 0 ve önceki dönem sorgulanmaz', async () => {
      tx.ledgerEntry.groupBy
        .mockReset()
        .mockResolvedValue([
          sumGroup(EntryDirection.CREDIT, '1700'),
          sumGroup(EntryDirection.DEBIT, '450'),
        ]);
      tx.account.findUniqueOrThrow.mockResolvedValue({ balance: D('1250') });

      const report = await service.getAccountReport(ACC, {});

      expect(report.openingBalance).toBe('0.00');
      expect(tx.ledgerEntry.groupBy).toHaveBeenCalledTimes(1);
    });
  });
});

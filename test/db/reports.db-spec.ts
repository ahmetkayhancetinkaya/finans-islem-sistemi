import { createCustomerWithAccounts, createTestApp, TestContext } from './helpers';

/**
 * Raporlardaki ham SQL sorgularının (date_trunc, FILTER, JOIN) gerçek PostgreSQL'de
 * doğru sonuç verdiğini doğrular.
 */
describe('Raporlar (gerçek PostgreSQL)', () => {
  let ctx: TestContext;
  let a: string;
  let b: string;
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    ctx = await createTestApp();

    // TRY: A'ya 1000 yükle, 200 çek, B'ye 300 transfer, 5000 çekmeyi dene (başarısız)
    // USD: 50 yükle
    ({
      accountIds: [a, b],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '1000.00' }, {}]));
    await createCustomerWithAccounts(ctx, [{ currency: 'USD', deposit: '50.00' }]);
    const http = ctx.http;
    await http()
      .post('/api/v1/transactions/withdraw')
      .send({ accountId: a, amount: '200.00' })
      .expect(201);
    await http()
      .post('/api/v1/transactions/transfer')
      .send({ sourceAccountId: a, targetAccountId: b, amount: '300.00' })
      .expect(201);
    await http()
      .post('/api/v1/transactions/withdraw')
      .send({ accountId: a, amount: '5000.00' })
      .expect(422);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('özet: para birimi bazında giriş, çıkış, net akış', async () => {
    const res = await ctx.http().get('/api/v1/reports/summary').expect(200);

    expect(res.body.byCurrency).toEqual([
      expect.objectContaining({
        currency: 'TRY',
        totalInflow: '1000.00',
        totalOutflow: '200.00',
        netFlow: '800.00',
        transfer: { count: 1, total: '300.00' },
      }),
      expect.objectContaining({ currency: 'USD', totalInflow: '50.00', netFlow: '50.00' }),
    ]);
    expect(res.body.transactionCounts).toEqual({ total: 5, success: 4, failed: 1, pending: 0 });
  });

  it('özet: para birimi filtresi', async () => {
    const res = await ctx.http().get('/api/v1/reports/summary?currency=USD').expect(200);
    expect(res.body.byCurrency).toHaveLength(1);
    expect(res.body.transactionCounts.total).toBe(1);
  });

  it('istatistik: başarı oranı ve başarısızlık sebepleri', async () => {
    const res = await ctx.http().get('/api/v1/reports/transaction-stats').expect(200);

    expect(res.body).toMatchObject({ success: 4, failed: 1, successRate: '80.00' });
    expect(res.body.failureReasons).toEqual([{ code: 'INSUFFICIENT_BALANCE', count: 1 }]);
    const withdrawal = res.body.byType.find((t: { type: string }) => t.type === 'WITHDRAWAL');
    expect(withdrawal).toMatchObject({ success: 1, failed: 1, successRate: '50.00' });
  });

  it.each(['daily', 'weekly', 'monthly'])(
    'dönemsel (%s): bugünün dilimi doğru toplamları içerir',
    async (period) => {
      const res = await ctx
        .http()
        .get(
          `/api/v1/reports/periodic?period=${period}&startDate=${today}&endDate=${today}&currency=TRY`,
        )
        .expect(200);

      expect(res.body.series).toHaveLength(1);
      const [bucket] = res.body.series[0].buckets;
      expect(bucket).toMatchObject({
        deposit: { count: 1, total: '1000.00' },
        withdrawal: { count: 1, total: '200.00' },
        transfer: { count: 1, total: '300.00' },
        successCount: 3,
        failedCount: 1,
        totalCount: 4,
      });
    },
  );

  it('dönemsel: hesap filtresi sadece o hesabın işlemlerini sayar', async () => {
    const res = await ctx
      .http()
      .get(`/api/v1/reports/periodic?startDate=${today}&endDate=${today}&accountId=${b}`)
      .expect(200);
    expect(res.body.series[0].buckets[0]).toMatchObject({ transfer: { count: 1 }, totalCount: 1 });
  });

  it('hesap raporu: giriş, çıkış, dönem sonu bakiye ve mutabakat', async () => {
    const res = await ctx.http().get(`/api/v1/reports/accounts/${a}`).expect(200);

    expect(res.body).toMatchObject({
      openingBalance: '0.00',
      totalIn: '1000.00',
      totalOut: '500.00',
      netChange: '500.00',
      closingBalance: '500.00',
      movements: {
        deposit: { count: 1, total: '1000.00' },
        withdrawal: { count: 1, total: '200.00' },
        transferOut: { count: 1, total: '300.00' },
        transferIn: { count: 0, total: '0.00' },
      },
      transactionCounts: { success: 3, failed: 1 },
      reconciled: true,
    });
  });

  it('hesap raporu: başlangıç tarihi sonrasıysa tüm hareketler açılış bakiyesine girer', async () => {
    const res = await ctx
      .http()
      .get(`/api/v1/reports/accounts/${a}?startDate=${tomorrow}`)
      .expect(200);
    expect(res.body).toMatchObject({
      openingBalance: '500.00',
      totalIn: '0.00',
      totalOut: '0.00',
      closingBalance: '500.00',
    });
  });

  it('hesap raporu: alıcı hesap gelen transferi görür', async () => {
    const res = await ctx.http().get(`/api/v1/reports/accounts/${b}`).expect(200);
    expect(res.body).toMatchObject({
      movements: { transferIn: { count: 1, total: '300.00' } },
      closingBalance: '300.00',
      reconciled: true,
    });
  });
});

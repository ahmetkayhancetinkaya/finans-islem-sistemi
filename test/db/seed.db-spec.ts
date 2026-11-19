import { DEMO_EMPLOYEE_EMAIL, DEMO_PASSWORD, seedDemoData } from '../../src/database/seed';
import { createTestApp, TestContext } from './helpers';

describe('Demo verisi (gerçek PostgreSQL)', () => {
  let ctx: TestContext;
  const silent = () => undefined;

  beforeAll(async () => {
    ctx = await createTestApp();
    await seedDemoData(ctx.prisma, silent);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('ikinci çalıştırmada veri eklemez', async () => {
    const before = await ctx.prisma.transaction.count();
    expect(await seedDemoData(ctx.prisma, silent)).toBe(false);
    expect(await ctx.prisma.transaction.count()).toBe(before);
  });

  it('demo çalışanı ve müşterisi giriş yapabilir', async () => {
    const employee = await ctx.loginAs(DEMO_EMPLOYEE_EMAIL, DEMO_PASSWORD);
    await employee.get('/api/v1/reports/summary').expect(200);

    const customer = await ctx.loginAs('ayse.yilmaz@demo.bank', DEMO_PASSWORD);
    const me = await customer.get('/api/v1/auth/me').expect(200);
    const accounts = await customer
      .get(`/api/v1/customers/${me.body.customer.id}/accounts`)
      .expect(200);
    expect(accounts.body.length).toBe(2);
  });

  it('her hesabın bakiyesi hareket toplamıyla tutarlı (mutabakat)', async () => {
    const employee = await ctx.loginAs(DEMO_EMPLOYEE_EMAIL, DEMO_PASSWORD);
    const accounts = await ctx.prisma.account.findMany({ select: { id: true } });
    for (const { id } of accounts) {
      const report = await employee.get(`/api/v1/reports/accounts/${id}`).expect(200);
      expect(report.body.reconciled).toBe(true);
    }
  });

  it('dönemsel rapor son 30 güne yayılmış veri döner', async () => {
    const employee = await ctx.loginAs(DEMO_EMPLOYEE_EMAIL, DEMO_PASSWORD);
    const res = await employee
      .get('/api/v1/reports/periodic?period=daily&currency=TRY')
      .expect(200);
    const activeDays = res.body.series[0].buckets.filter(
      (b: { totalCount: number }) => b.totalCount > 0,
    );
    expect(activeDays.length).toBeGreaterThan(20);
  });
});

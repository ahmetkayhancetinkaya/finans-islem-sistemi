import type { TraceView } from '../../src/tracing/trace-view';
import {
  Agent,
  createCustomerWithAccounts,
  createTestApp,
  loginAsCustomer,
  TestContext,
} from './helpers';

/** İstek akışı paneli (gerçek PostgreSQL + Redis + OpenTelemetry). */
describe('İstek akışı (tracing)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp({ tracing: true });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  /** İsteği atar, X-Trace-Id ile o isteğin akışını getirir */
  async function traceOf(
    agent: Agent,
    send: (a: Agent) => Promise<{ headers: Record<string, string> }>,
  ) {
    const res = await send(agent);
    const traceId = res.headers['x-trace-id'];
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    const trace = await agent.get(`/api/v1/dev/traces/${traceId}`).expect(200);
    return { traceId, view: trace.body as TraceView };
  }

  it('tracing açık olduğunu bildirir', async () => {
    const res = await ctx.anon().get('/api/v1/dev/tracing').expect(200);
    expect(res.body).toEqual({ enabled: true });
  });

  it('listeleme isteğinin tüm katmanları: Redis, guard, validasyon, controller, servis, Prisma, SQL', async () => {
    await createCustomerWithAccounts(ctx, []);
    const { view } = await traceOf(ctx.http(), (a) =>
      a.get('/api/v1/customers?limit=5').expect(200),
    );

    expect(view).toMatchObject({ method: 'GET', path: '/api/v1/customers', status: 200 });
    const names = view.steps.map((s) => s.name);
    const layers = new Set(view.steps.map((s) => s.layer));
    expect([...layers]).toEqual(
      expect.arrayContaining([
        'http',
        'redis',
        'guard',
        'validation',
        'controller',
        'service',
        'orm',
        'db',
      ]),
    );
    expect(names).toEqual(
      expect.arrayContaining([
        'AuthGuard',
        'ValidationPipe ListCustomersQueryDto',
        'CustomersController.findAll',
        'CustomersService.findAll',
        'ActiveUserService.resolve',
        'Prisma Customer.findMany',
      ]),
    );

    // Validasyon adımı DTO kurallarını taşır
    const validation = view.steps.find((s) => s.layer === 'validation')!;
    expect(JSON.parse(String(validation.attributes['validation.rules']))).toMatchObject({
      limit: expect.arrayContaining(['isInt', 'max(100)']),
    });

    // Müşteri listesi SQL'i customers tablosunu ve kolonlarını içerir
    const sql = view.steps.find(
      (s) => s.layer === 'db' && s.tables?.some((t) => t.table === 'customers'),
    );
    expect(sql?.sql).toContain('"public"."customers"');
    expect(sql?.tables?.find((t) => t.table === 'customers')?.columns).toEqual(
      expect.arrayContaining(['first_name', 'email']),
    );

    // Controller adımı servisin, servis Prisma'nın atasıdır (ağaç doğru kurulmuş)
    const controller = view.steps.find((s) => s.name === 'CustomersController.findAll')!;
    const service = view.steps.find((s) => s.name === 'CustomersService.findAll')!;
    expect(service.parentId).toBe(controller.id);
    expect(service.depth).toBeGreaterThan(controller.depth);

    // Her adımın altında çalışan kaynak kod: metot, DTO sınıfı ve Prisma çağrısının satırları
    expect(controller.code).toMatchObject({ file: 'src/customers/customers.controller.ts' });
    expect(controller.code!.code).toContain('findAll(');
    expect(validation.code!.code).toContain('class ListCustomersQueryDto');
    expect(view.steps.find((s) => s.name === 'AuthGuard')!.code!.file).toBe(
      'src/auth/auth.guard.ts',
    );
    const prisma = view.steps.find((s) => s.name === 'Prisma Customer.findMany')!;
    expect(prisma.code!.code).toMatch(/customer\s*\.findMany\(/);
    expect(prisma.code!.startLine).toBeGreaterThanOrEqual(service.code!.startLine);
  });

  it('para transferinde kilit (FOR NO KEY UPDATE), ledger ve transaction adımları görünür', async () => {
    const a = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]);
    const b = await createCustomerWithAccounts(ctx, [{}]);
    const { view } = await traceOf(ctx.http(), (agent) =>
      agent
        .post('/api/v1/transactions/transfer')
        .send({
          sourceAccountId: a.accountIds[0],
          targetAccountId: b.accountIds[0],
          amount: '10.00',
        })
        .expect(201),
    );

    const names = view.steps.map((s) => s.name);
    expect(names).toEqual(
      expect.arrayContaining(['TransactionsService.transfer', 'MoneyMovementService.lockAccounts']),
    );
    const sqls = view.steps.filter((s) => s.layer === 'db').map((s) => s.sql ?? '');
    expect(sqls.some((q) => /FOR NO KEY UPDATE/.test(q))).toBe(true);
    expect(sqls.some((q) => /INSERT INTO "public"."ledger_entries"/.test(q))).toBe(true);
  });

  it('validasyon hatası: hata filtresi adımı ve hatalı validasyon görünür, servis hiç çalışmaz', async () => {
    const { view } = await traceOf(ctx.http(), (a) =>
      a.post('/api/v1/customers').send({ email: 'gecersiz' }).expect(400),
    );

    expect(view.status).toBe(400);
    expect(view.steps.find((s) => s.layer === 'validation')).toMatchObject({ status: 'error' });
    expect(
      view.steps.some((s) => s.name.startsWith('AllExceptionsFilter → 400 VALIDATION_ERROR')),
    ).toBe(true);
    expect(view.steps.some((s) => s.name === 'CustomersService.create')).toBe(false);
  });

  it("bir trace'i sadece isteği yapan oturum görebilir", async () => {
    const res = await ctx.http().get('/api/v1/customers').expect(200);
    const traceId = res.headers['x-trace-id'];

    const other = await createCustomerWithAccounts(ctx, []);
    const otherAgent = await loginAsCustomer(ctx, other);
    await otherAgent.get(`/api/v1/dev/traces/${traceId}`).expect(404);
    await ctx.anon().get(`/api/v1/dev/traces/${traceId}`).expect(401);
  });

  it('panelin kendi istekleri izlenmez (sonsuz döngü olmaz)', async () => {
    const res = await ctx.http().get('/api/v1/dev/tracing').expect(200);
    expect(res.headers['x-trace-id']).toBeUndefined();
  });
});

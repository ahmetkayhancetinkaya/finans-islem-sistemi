import { MoneyMovementService } from '../../src/transactions/movement/money-movement.service';
import { balanceOf, createCustomerWithAccounts, createTestApp, TestContext } from './helpers';

/**
 * Eşzamanlılık testleri: istekler gerçekten aynı anda gönderilir ve gerçek PostgreSQL
 * satır kilitlerinin (SELECT ... FOR NO KEY UPDATE) tutarlılığı koruduğu doğrulanır.
 */
describe('Eşzamanlılık (gerçek PostgreSQL)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('aynı hesaba aynı anda 20 çekim: bakiye asla eksiye düşmez, tam 10 tanesi başarılı olur', async () => {
    const {
      accountIds: [account],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]);

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        ctx
          .http()
          .post('/api/v1/transactions/withdraw')
          .send({ accountId: account, amount: '10.00' }),
      ),
    );

    const succeeded = responses.filter((r) => r.status === 201);
    const failed = responses.filter((r) => r.status !== 201);

    expect(succeeded).toHaveLength(10);
    expect(failed).toHaveLength(10);
    failed.forEach((r) => expect(r.body.code).toBe('INSUFFICIENT_BALANCE'));
    expect(await balanceOf(ctx, account)).toBe('0.00');

    // Her başarılı çekim farklı bir bakiye görmüş olmalı: 90, 80, ..., 0
    const balancesAfter = succeeded.map((r) => r.body.entries[0].balanceAfter).sort();
    expect(new Set(balancesAfter).size).toBe(10);

    const report = await ctx.http().get(`/api/v1/reports/accounts/${account}`).expect(200);
    expect(report.body.reconciled).toBe(true);
    expect(report.body.transactionCounts).toMatchObject({ success: 11, failed: 10 });
  });

  it('karşılıklı transferler (A->B ve B->A) aynı anda: deadlock olmaz, toplam para korunur', async () => {
    const {
      accountIds: [a, b],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '1000.00' }, { deposit: '1000.00' }]);

    const transfer = (from: string, to: string) =>
      ctx
        .http()
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: from, targetAccountId: to, amount: '7.50' });

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? transfer(a, b) : transfer(b, a))),
    );

    responses.forEach((r) => expect(r.status).toBe(201));
    expect(await balanceOf(ctx, a)).toBe('1000.00');
    expect(await balanceOf(ctx, b)).toBe('1000.00');
  });

  it('hesap kilidi, o hesaba referans veren kayıtları bloklamaz (FOR NO KEY UPDATE, deadlock önleme)', async () => {
    // Regresyon: FOR UPDATE ile kilitlenen hesaba, yabancı anahtar kontrolü yapan bir INSERT
    // (yeni işlemin PENDING kaydı) bekliyordu; ters yönlü transferlerle deadlock oluşuyordu.
    const {
      accountIds: [account],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '10.00' }]);
    const movement = ctx.app.get(MoneyMovementService);

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));

    const lockHolder = ctx.prisma.$transaction(
      async (tx) => {
        await movement.lockAccounts(tx, [account]);
        locked();
        await held; // kilit, aşağıdaki INSERT bitene kadar tutulur
      },
      { timeout: 10_000 },
    );
    await lockTaken;

    const started = Date.now();
    await ctx.prisma.transaction.create({
      data: {
        referenceNo: 'TRX-TEST-LOCK00001',
        type: 'DEPOSIT',
        amount: '1.00',
        currency: 'TRY',
        targetAccountId: account,
      },
    });
    const waitedMs = Date.now() - started;
    release();
    await lockHolder;

    expect(waitedMs).toBeLessThan(1_000);
  });

  it('aynı iki hesap arasında 60 eşzamanlı karşılıklı transfer: hepsi başarılı, para korunur', async () => {
    const {
      accountIds: [a, b],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '1000.00' }, { deposit: '1000.00' }]);
    const responses = await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        ctx
          .http()
          .post('/api/v1/transactions/transfer')
          .send({ sourceAccountId: i % 2 ? b : a, targetAccountId: i % 2 ? a : b, amount: '1.00' }),
      ),
    );
    expect(responses.map((r) => r.status).filter((s) => s !== 201)).toEqual([]);
    expect(await balanceOf(ctx, a)).toBe('1000.00');
    expect(await balanceOf(ctx, b)).toBe('1000.00');
  });

  it('aynı Idempotency-Key ile aynı anda 10 istek: para tek bir kez hareket eder', async () => {
    const {
      accountIds: [account],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '10.00' }]);
    const key = `concurrent-${Date.now()}`;

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        ctx
          .http()
          .post('/api/v1/transactions/deposit')
          .set('Idempotency-Key', key)
          .send({ accountId: account, amount: '50.00' }),
      ),
    );

    // Her istek ya işlenir/tekrar oynatılır (201) ya da "hâlâ işleniyor" (409) alır
    responses.forEach((r) => expect([201, 409]).toContain(r.status));
    expect(await balanceOf(ctx, account)).toBe('60.00');
    expect(await ctx.prisma.transaction.count({ where: { idempotencyKey: key } })).toBe(1);
  });
});

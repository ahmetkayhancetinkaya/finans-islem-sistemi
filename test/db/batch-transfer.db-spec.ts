import {
  balanceOf,
  createCustomerWithAccounts,
  createTestApp,
  loginAsCustomer,
  TestContext,
} from './helpers';

/** Toplu transfer (gerçek PostgreSQL): ya hep ya hiç, ledger tutarlılığı, idempotency, yetki. */
describe('Toplu transfer', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const url = '/api/v1/transactions/batch-transfer';

  it('tüm alıcılara tek seferde gönderir; her alıcı için ayrı işlem ve doğru ledger yazar', async () => {
    const company = await createCustomerWithAccounts(ctx, [{ deposit: '1000.00' }]);
    const a = await createCustomerWithAccounts(ctx, [{}]);
    const b = await createCustomerWithAccounts(ctx, [{}]);
    const [source] = company.accountIds;

    const res = await ctx
      .http()
      .post(url)
      .send({
        sourceAccountId: source,
        items: [
          { targetAccountId: a.accountIds[0], amount: '300.00', description: 'Kasım maaşı' },
          { targetAccountNumber: b.accountNumbers[0], amount: '200.50' },
          { targetAccountId: a.accountIds[0], amount: '99.50', description: 'Prim' },
        ],
      })
      .expect(201);

    expect(res.body).toMatchObject({
      count: 3,
      totalAmount: '600.00',
      sourceBalanceAfter: '400.00',
      currency: 'TRY',
    });
    expect(res.body.transactions).toHaveLength(3);
    // Kaynağın sıralı "işlem sonrası bakiye"leri: 700 → 499.50 → 400
    const debits = res.body.transactions.map(
      (t: { entries: { direction: string; balanceAfter: string }[] }) =>
        t.entries.find((e) => e.direction === 'DEBIT')!.balanceAfter,
    );
    expect(debits).toEqual(['700.00', '499.50', '400.00']);

    expect(await balanceOf(ctx, source)).toBe('400.00');
    expect(await balanceOf(ctx, a.accountIds[0])).toBe('399.50');
    expect(await balanceOf(ctx, b.accountIds[0])).toBe('200.50');

    // Mutabakat: hesap raporu ledger toplamıyla bakiyeyi karşılaştırır
    const report = await ctx.http().get(`/api/v1/reports/accounts/${source}`).expect(200);
    expect(report.body.reconciled).toBe(true);
  });

  it('bakiye toplamı yetmezse hiçbir para hareket etmez, kalemler FAILED kaydedilir', async () => {
    const company = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]);
    const a = await createCustomerWithAccounts(ctx, [{}]);
    const [source] = company.accountIds;

    const res = await ctx
      .http()
      .post(url)
      .send({
        sourceAccountId: source,
        items: [
          { targetAccountId: a.accountIds[0], amount: '60.00' },
          { targetAccountId: a.accountIds[0], amount: '60.00' },
        ],
      })
      .expect(422);
    expect(res.body.code).toBe('INSUFFICIENT_BALANCE');

    expect(await balanceOf(ctx, source)).toBe('100.00');
    expect(await balanceOf(ctx, a.accountIds[0])).toBe('0.00');
    const failed = await ctx.prisma.transaction.count({
      where: { sourceAccountId: source, status: 'FAILED', failureCode: 'INSUFFICIENT_BALANCE' },
    });
    expect(failed).toBe(2);
  });

  it('kurala uymayan kalemin sırasını döner (pasif alıcı)', async () => {
    const company = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]);
    const ok = await createCustomerWithAccounts(ctx, [{}]);
    const passive = await createCustomerWithAccounts(ctx, [{}]);
    await ctx
      .http()
      .patch(`/api/v1/accounts/${passive.accountIds[0]}/status`)
      .send({ status: 'PASSIVE' })
      .expect(200);

    const res = await ctx
      .http()
      .post(url)
      .send({
        sourceAccountId: company.accountIds[0],
        items: [
          { targetAccountId: ok.accountIds[0], amount: '10.00' },
          { targetAccountId: passive.accountIds[0], amount: '10.00' },
        ],
      })
      .expect(422);
    expect(res.body).toMatchObject({ code: 'ACCOUNT_INACTIVE', details: { itemIndex: 1 } });
    expect(await balanceOf(ctx, ok.accountIds[0])).toBe('0.00');
  });

  it('aynı Idempotency-Key ile tekrar gönderim parayı ikinci kez hareket ettirmez', async () => {
    const company = await createCustomerWithAccounts(ctx, [{ deposit: '500.00' }]);
    const a = await createCustomerWithAccounts(ctx, [{}]);
    const body = {
      sourceAccountId: company.accountIds[0],
      items: [{ targetAccountId: a.accountIds[0], amount: '120.00' }],
    };

    const first = await ctx
      .http()
      .post(url)
      .set('Idempotency-Key', 'maas-kasim-2026')
      .send(body)
      .expect(201);
    const again = await ctx
      .http()
      .post(url)
      .set('Idempotency-Key', 'maas-kasim-2026')
      .send(body)
      .expect(201);

    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.transactions.map((t: { id: string }) => t.id)).toEqual(
      first.body.transactions.map((t: { id: string }) => t.id),
    );
    expect(await balanceOf(ctx, a.accountIds[0])).toBe('120.00');

    // Aynı anahtarla farklı içerik reddedilir
    const changed = { ...body, items: [{ ...body.items[0], amount: '1.00' }] };
    const res = await ctx
      .http()
      .post(url)
      .set('Idempotency-Key', 'maas-kasim-2026')
      .send(changed)
      .expect(422);
    expect(res.body.code).toBe('IDEMPOTENCY_KEY_MISMATCH');
  });

  it('müşteri sadece kendi hesabından gönderebilir; kendine gönderim ve boş liste reddedilir', async () => {
    const owner = await createCustomerWithAccounts(ctx, [{ deposit: '50.00' }]);
    const other = await createCustomerWithAccounts(ctx, [{ deposit: '50.00' }]);
    const agent = await loginAsCustomer(ctx, owner);

    await agent
      .post(url)
      .send({
        sourceAccountId: other.accountIds[0],
        items: [{ targetAccountId: owner.accountIds[0], amount: '1.00' }],
      })
      .expect(404);

    const self = await agent
      .post(url)
      .send({
        sourceAccountId: owner.accountIds[0],
        items: [{ targetAccountId: owner.accountIds[0], amount: '1.00' }],
      })
      .expect(422);
    expect(self.body).toMatchObject({ code: 'SAME_ACCOUNT_TRANSFER', details: { itemIndex: 0 } });

    await agent.post(url).send({ sourceAccountId: owner.accountIds[0], items: [] }).expect(400);
  });

  it('eşzamanlı toplu transferler kaynak bakiyeyi eksiye düşüremez', async () => {
    const company = await createCustomerWithAccounts(ctx, [{ deposit: '1000.00' }]);
    const targets = await Promise.all([1, 2, 3].map(() => createCustomerWithAccounts(ctx, [{}])));
    const send = () =>
      ctx
        .http()
        .post(url)
        .send({
          sourceAccountId: company.accountIds[0],
          items: targets.map((t) => ({ targetAccountId: t.accountIds[0], amount: '100.00' })),
        });

    // Her biri 300; 1000 ile en fazla 3 tanesi geçebilir
    const results = await Promise.all(Array.from({ length: 6 }, send));
    const ok = results.filter((r) => r.status === 201).length;
    expect(ok).toBe(3);
    expect(
      results.filter((r) => r.status === 422).every((r) => r.body.code === 'INSUFFICIENT_BALANCE'),
    ).toBe(true);
    expect(await balanceOf(ctx, company.accountIds[0])).toBe('100.00');
  });
});

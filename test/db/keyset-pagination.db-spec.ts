import { createCustomerWithAccounts, createTestApp, TestContext } from './helpers';

/**
 * Keyset (cursor) sayfalama (gerçek PostgreSQL): imleçle tüm sayfalar gezildiğinde her işlem
 * tam bir kez gelir ve sıralama sayfa numarasıyla gezmekle aynıdır.
 */
describe('Keyset sayfalama', () => {
  let ctx: TestContext;
  let accountId: string;
  const COUNT = 23;

  beforeAll(async () => {
    ctx = await createTestApp();
    const data = await createCustomerWithAccounts(ctx, [{}]);
    [accountId] = data.accountIds;
    for (let i = 1; i <= COUNT; i++) {
      // Aynı tutarlar da var: eşit değerlerde id ile kararlı sıralama sınanır
      const amount = `${(i % 5) + 1}.00`;
      await ctx.http().post('/api/v1/transactions/deposit').send({ accountId, amount }).expect(201);
    }
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  /** İmleçle sonuna kadar gezer, her sayfanın meta bilgisini de toplar. */
  async function walk(url: string) {
    const ids: string[] = [];
    const metas: Record<string, unknown>[] = [];
    let cursor: string | null = null;
    do {
      const sep = url.includes('?') ? '&' : '?';
      const res: {
        body: {
          data: { id: string }[];
          meta: Record<string, unknown> & { nextCursor: string | null };
        };
      } = await ctx
        .http()
        .get(`${url}${sep}limit=5${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
        .expect(200);
      ids.push(...res.body.data.map((t: { id: string }) => t.id));
      metas.push(res.body.meta);
      cursor = res.body.meta.nextCursor;
    } while (cursor);
    return { ids, metas };
  }

  async function byPages(url: string) {
    const ids: string[] = [];
    for (let page = 1; page <= Math.ceil(COUNT / 5); page++) {
      const sep = url.includes('?') ? '&' : '?';
      const res = await ctx.http().get(`${url}${sep}limit=5&page=${page}`).expect(200);
      ids.push(...res.body.data.map((t: { id: string }) => t.id));
    }
    return ids;
  }

  it.each([
    ['tarihe göre (varsayılan)', ''],
    ['tutara göre artan', '?sortBy=amount&sortOrder=asc'],
    ['tutara göre azalan', '?sortBy=amount&sortOrder=desc'],
  ])('hesap geçmişi, %s: her işlem bir kez, sayfa numarasıyla aynı sırada', async (_l, qs) => {
    const url = `/api/v1/accounts/${accountId}/transactions${qs}`;
    const { ids, metas } = await walk(url);
    expect(ids).toHaveLength(COUNT);
    expect(new Set(ids).size).toBe(COUNT);
    expect(ids).toEqual(await byPages(url));

    // İlk sayfa (imleçsiz) toplamı sayar; imleçli sayfalar COUNT çalıştırmaz
    expect(metas[0]).toMatchObject({ page: 1, total: COUNT });
    expect(metas.slice(1).every((m) => m.total === null && m.page === null)).toBe(true);
    expect(metas[metas.length - 1].nextCursor).toBeNull();
  });

  it('tüm işlemler listesi imleçle gezilir (filtreyle birlikte)', async () => {
    const { ids } = await walk('/api/v1/transactions?type=DEPOSIT&status=SUCCESS');
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(COUNT);
  });

  it('bozuk veya değiştirilmiş imleç 400 VALIDATION_ERROR döner', async () => {
    const res = await ctx
      .http()
      .get(`/api/v1/accounts/${accountId}/transactions?cursor=bozuk-imlec`)
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});

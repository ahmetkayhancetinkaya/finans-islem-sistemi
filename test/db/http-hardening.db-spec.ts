import { createTestApp, TestContext } from './helpers';

/**
 * HTTP katmanı sertleştirmeleri (gerçek Redis): güvenlik başlıkları (helmet), istek kimliği
 * (X-Request-Id) ve Redis'te sayılan genel istek sınırı (429).
 */
describe('HTTP güvenlik başlıkları, istek kimliği ve istek sınırı', () => {
  const LIMIT = 15;
  let ctx: TestContext;
  let previous: string | undefined;

  beforeAll(async () => {
    // Bu dosya için sınırı aç (testlerde varsayılan kapalı); diğer test dosyalarını etkilemesin
    previous = process.env.RATE_LIMIT_PER_MINUTE;
    process.env.RATE_LIMIT_PER_MINUTE = String(LIMIT);
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
    if (previous === undefined) delete process.env.RATE_LIMIT_PER_MINUTE;
    else process.env.RATE_LIMIT_PER_MINUTE = previous;
  });

  it('güvenlik başlıklarını ekler, Express sürüm bilgisini gizler', async () => {
    const res = await ctx.anon().get('/api/v1/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('her yanıta istek kimliği ekler; geçerli gelen kimliği korur, geçersizini yeniler', async () => {
    const generated = await ctx.anon().get('/api/v1/health').expect(200);
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const kept = await ctx.anon().get('/api/v1/health').set('X-Request-Id', 'istemci-kimligi-42');
    expect(kept.headers['x-request-id']).toBe('istemci-kimligi-42');

    // Log enjeksiyonu denemesi: güvenli karakterlerden oluşmayan kimlik kabul edilmez
    const replaced = await ctx
      .anon()
      .get('/api/v1/health')
      .set('X-Request-Id', '<script>alert(1)</script>');
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sınır aşılınca 429 TOO_MANY_REQUESTS döner; oturumsuz istekler de sayılır', async () => {
    await ctx.redis.flushDb(); // girişte harcanan istekleri sıfırla
    const statuses: number[] = [];
    for (let i = 0; i < LIMIT + 3; i++) {
      statuses.push((await ctx.anon().get('/api/v1/customers')).status);
    }
    expect(statuses.slice(0, LIMIT).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(LIMIT)).toEqual([429, 429, 429]);

    const res = await ctx.anon().get('/api/v1/customers').expect(429);
    expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('sağlık kontrolü sınıra takılmaz', async () => {
    await ctx.anon().get('/api/v1/health').expect(200);
  });
});

import { RedisSessionStore } from '../../src/redis/redis-session.store';
import { createTestApp, TestContext } from './helpers';

/** Redis oturum altyapısının gerçek Redis ile çalıştığını doğrular. */
describe('Oturum altyapısı (gerçek Redis)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('health: veritabanı ve Redis çalışıyor', async () => {
    const res = await ctx.anon().get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('giriş yapmamış ziyaretçiye oturum çerezi ve Redis kaydı oluşturulmaz', async () => {
    const before = (await ctx.redis.keys('sess:*')).length;
    const res = await ctx.anon().get('/api/v1/health').expect(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((await ctx.redis.keys('sess:*')).length).toBe(before);
  });

  describe('RedisSessionStore', () => {
    const store = () => new RedisSessionStore(ctx.redis, 60);
    const session = { cookie: { originalMaxAge: 60_000 }, userId: 'u-1' } as never;
    const promisify = <T>(fn: (cb: (err?: unknown, v?: T) => void) => void) =>
      new Promise<T | undefined>((resolve, reject) => fn((e, v) => (e ? reject(e) : resolve(v))));

    it('yazar, okur, süre sonu koyar ve siler', async () => {
      const s = store();
      await promisify((cb) => s.set('test-sid', session, cb));

      expect(await promisify((cb) => s.get('test-sid', cb))).toMatchObject({ userId: 'u-1' });
      const ttl = await ctx.redis.ttl('sess:test-sid');
      expect(ttl).toBeGreaterThan(55);
      expect(ttl).toBeLessThanOrEqual(60);

      await promisify((cb) => s.destroy('test-sid', cb));
      expect(await promisify((cb) => s.get('test-sid', cb))).toBeNull();
    });

    it('touch süreyi yeniler', async () => {
      const s = store();
      await promisify((cb) => s.set('touch-sid', session, cb));
      await ctx.redis.expire('sess:touch-sid', 5);

      await promisify((cb) => s.touch('touch-sid', session, cb));

      expect(await ctx.redis.ttl('sess:touch-sid')).toBeGreaterThan(55);
    });
  });
});

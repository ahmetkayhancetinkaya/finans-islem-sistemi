import { UserRole } from '@prisma/client';
import request from 'supertest';
import { hashPassword } from '../../src/auth/password';
import { LOCK_SECONDS, MAX_FAILED_ATTEMPTS } from '../../src/auth/login-throttle.service';
import { createTestApp, resetRedis, TestContext } from './helpers';

const COOKIE = 'fis.sid';

/** Set-Cookie başlığından oturum çerezini ("fis.sid=...") çıkarır. */
function sessionCookie(res: request.Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith(`${COOKIE}=`))?.split(';')[0];
}

describe('Kimlik doğrulama (gerçek PostgreSQL + Redis)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.prisma.user.create({
      data: {
        email: 'calisan@banka.test',
        passwordHash: await hashPassword('Calisan123'),
        role: UserRole.EMPLOYEE,
      },
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const login = (email: string, password: string, cookie?: string) => {
    const req = ctx.anon().post('/api/v1/auth/login').send({ email, password });
    return cookie ? req.set('Cookie', cookie) : req;
  };

  describe('kayıt', () => {
    const body = {
      firstName: 'Ayşe',
      lastName: 'Yılmaz',
      email: 'Ayse.Kayit@Example.com',
      password: 'Guvenli123',
    };

    it('müşteri ve kullanıcıyı oluşturur, otomatik giriş yapar', async () => {
      const res = await ctx.anon().post('/api/v1/auth/register').send(body).expect(201);

      expect(res.body).toMatchObject({
        email: 'ayse.kayit@example.com',
        role: 'CUSTOMER',
        customer: { firstName: 'Ayşe', lastName: 'Yılmaz' },
      });
      const cookie = sessionCookie(res);
      expect(cookie).toBeDefined();

      const me = await ctx.anon().get('/api/v1/auth/me').set('Cookie', cookie!).expect(200);
      expect(me.body.id).toBe(res.body.id);
    });

    it('şifre veritabanında argon2id hash olarak saklanır', async () => {
      const user = await ctx.prisma.user.findUniqueOrThrow({
        where: { email: 'ayse.kayit@example.com' },
      });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.passwordHash).not.toContain('Guvenli123');
    });

    it('aynı e-postayla ikinci kayıt 409 alır ve yarım kayıt bırakmaz', async () => {
      const before = await ctx.prisma.customer.count();
      const res = await ctx.anon().post('/api/v1/auth/register').send(body).expect(409);

      expect(res.body.code).toBe('EMAIL_ALREADY_REGISTERED');
      expect(await ctx.prisma.customer.count()).toBe(before);
    });

    it('şubede açılmış (kullanıcısız) bir müşterinin e-postasıyla kayıt olunamaz', async () => {
      await ctx.prisma.customer.create({
        data: { firstName: 'Şube', lastName: 'Müşterisi', email: 'sube@example.com' },
      });
      const res = await ctx
        .http()
        .post('/api/v1/auth/register')
        .send({ ...body, email: 'sube@example.com' })
        .expect(409);
      expect(res.body.code).toBe('EMAIL_ALREADY_REGISTERED');
      expect(await ctx.prisma.user.count({ where: { email: 'sube@example.com' } })).toBe(0);
    });
  });

  describe('giriş ve çıkış', () => {
    it("çalışan giriş yapar; oturum Redis'te 30 dk süreyle tutulur", async () => {
      const res = await login('calisan@banka.test', 'Calisan123').expect(200);

      expect(res.body).toMatchObject({ role: 'EMPLOYEE', customer: null });
      expect(res.body).not.toHaveProperty('passwordHash');

      const raw = (res.headers['set-cookie'] as unknown as string[]).join(';');
      expect(raw).toMatch(/HttpOnly/i);
      expect(raw).toMatch(/SameSite=Lax/i);

      const keys = await ctx.redis.keys('sess:*');
      expect(keys.length).toBeGreaterThan(0);
      const ttls = await Promise.all(keys.map((k) => ctx.redis.ttl(k)));
      expect(Math.max(...ttls)).toBeGreaterThan(29 * 60);
    });

    it('son giriş zamanı güncellenir', async () => {
      const user = await ctx.prisma.user.findUniqueOrThrow({
        where: { email: 'calisan@banka.test' },
      });
      expect(user.lastLoginAt).toBeInstanceOf(Date);
    });

    it('yanlış şifre ve kayıtlı olmayan e-posta aynı cevabı alır', async () => {
      const wrong = await login('calisan@banka.test', 'Yanlis123').expect(401);
      const unknown = await login('kimse@banka.test', 'Yanlis123').expect(401);

      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
      expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
      expect(wrong.body.message).toBe(unknown.body.message);
      await resetRedis(ctx.redis);
    });

    it('girişte oturum kimliği yenilenir; eski kimlik geçersiz olur (session fixation)', async () => {
      const first = sessionCookie(await login('calisan@banka.test', 'Calisan123').expect(200))!;
      const second = sessionCookie(
        await login('calisan@banka.test', 'Calisan123', first).expect(200),
      )!;

      expect(second).not.toBe(first);
      await ctx.anon().get('/api/v1/auth/me').set('Cookie', first).expect(401);
      await ctx.anon().get('/api/v1/auth/me').set('Cookie', second).expect(200);
    });

    it("çıkış oturumu Redis'ten siler; aynı çerez bir daha kullanılamaz", async () => {
      const cookie = sessionCookie(await login('calisan@banka.test', 'Calisan123').expect(200))!;
      const before = (await ctx.redis.keys('sess:*')).length;

      await ctx.anon().post('/api/v1/auth/logout').set('Cookie', cookie).expect(204);

      expect((await ctx.redis.keys('sess:*')).length).toBe(before - 1);
      const res = await ctx.anon().get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });

    it('oturum açıkken devre dışı bırakılan kullanıcının oturumu da kapanır', async () => {
      await ctx.prisma.user.create({
        data: {
          email: 'gecici@banka.test',
          passwordHash: await hashPassword('Gecici123'),
          role: UserRole.EMPLOYEE,
        },
      });
      const cookie = sessionCookie(await login('gecici@banka.test', 'Gecici123').expect(200))!;

      await ctx.prisma.user.update({
        where: { email: 'gecici@banka.test' },
        data: { isActive: false },
      });

      await ctx.anon().get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
      const res = await login('gecici@banka.test', 'Gecici123').expect(403);
      expect(res.body.code).toBe('ACCOUNT_DISABLED');
    });
  });

  describe('kaba kuvvet koruması', () => {
    beforeEach(() => resetRedis(ctx.redis));

    it(`${MAX_FAILED_ATTEMPTS} yanlış denemeden sonra doğru şifre bile 429 alır`, async () => {
      for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
        await login('calisan@banka.test', 'Yanlis123').expect(401);
      }

      const res = await login('calisan@banka.test', 'Calisan123').expect(429);

      expect(res.body.code).toBe('TOO_MANY_LOGIN_ATTEMPTS');
      expect(res.body.details.retryAfterSeconds).toBeGreaterThan(LOCK_SECONDS - 10);
      expect(res.body.details.retryAfterSeconds).toBeLessThanOrEqual(LOCK_SECONDS);
    });

    it('kilit süresi dolunca (Redis kaydı silinince) giriş tekrar mümkün', async () => {
      for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
        await login('calisan@banka.test', 'Yanlis123').expect(401);
      }
      await ctx.redis.del('auth:fail:calisan@banka.test'); // 15 dk beklemenin yerine

      await login('calisan@banka.test', 'Calisan123').expect(200);
    });

    it('başarılı giriş sayacı sıfırlar', async () => {
      for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
        await login('calisan@banka.test', 'Yanlis123').expect(401);
      }
      await login('calisan@banka.test', 'Calisan123').expect(200);

      expect(await ctx.redis.get('auth:fail:calisan@banka.test')).toBeNull();
    });

    it('kayıtlı olmayan e-postalar da kilitlenir (davranıştan kayıt bilgisi sızmaz)', async () => {
      for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
        await login('kimse@banka.test', 'Yanlis123').expect(401);
      }
      await login('kimse@banka.test', 'Yanlis123').expect(429);
    });
  });

  it('veritabanı kuralı: çalışan kullanıcısı bir müşteriye bağlanamaz', async () => {
    const customer = await ctx.prisma.customer.findFirstOrThrow();
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `INSERT INTO users (id, email, password_hash, role, customer_id, updated_at)
         VALUES (gen_random_uuid(), 'kural@test', 'x', 'EMPLOYEE', $1::uuid, now())`,
        customer.id,
      ),
    ).rejects.toThrow(/users_role_customer_link/);
  });
});

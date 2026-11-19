import { INestApplication } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ActiveUserService } from '../src/auth/active-user.service';
import { SessionUser } from '../src/auth/session-user';
import { setupApp } from '../src/common/setup-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';
import { createOfflineRedis } from './support/offline-redis';

/**
 * API katmanındaki validasyonun, istek servis katmanına ulaşmadan reddettiğini doğrular.
 * PrismaService sahte bir nesneyle değiştirilir: herhangi bir sorgu çalışırsa test patlar,
 * yani bu testler veritabanı ve Redis olmadan da güvenle koşar.
 *
 * Oturum: istekler varsayılan olarak giriş yapmış bir çalışan gibi gelir (sahte oturum).
 * `x-test-role: CUSTOMER` başlığı müşteri, `x-test-role: ANONYMOUS` oturumsuz istek demektir.
 */
const TEST_USERS: Record<string, SessionUser> = {
  EMPLOYEE: { id: 'u-employee', role: UserRole.EMPLOYEE, customerId: null },
  CUSTOMER: { id: 'u-customer', role: UserRole.CUSTOMER, customerId: 'c-1' },
};

function fakeSession(req: Request, _res: Response, next: NextFunction): void {
  const role = String(req.headers['x-test-role'] ?? 'EMPLOYEE');
  if (role !== 'ANONYMOUS') {
    (req as unknown as { session: { user: SessionUser } }).session = { user: TEST_USERS[role] };
  }
  next();
}
describe('API validasyonu (e2e)', () => {
  let app: INestApplication;
  // Model tablolarına (customer, account...) veya $transaction gibi metotlara erişim olursa
  // hata fırlatır; NestJS'in yaşam döngüsü kontrolleri (onModuleInit vb.) etkilenmez.
  const DB_ACCESSORS = new Set(['customer', 'account', 'transaction', 'ledgerEntry', 'user']);
  const prismaGuard = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (typeof prop === 'string' && (DB_ACCESSORS.has(prop) || prop.startsWith('$'))) {
          throw new Error(`Validasyon testinde veritabanına erişilmemeli (prisma.${prop})`);
        }
        return undefined;
      },
    },
  );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaGuard)
      .overrideProvider(REDIS_CLIENT)
      .useValue(createOfflineRedis())
      // Oturumdaki kullanıcıyı veritabanı yerine olduğu gibi kabul et
      .overrideProvider(ActiveUserService)
      .useValue({ resolve: (id: string) => Object.values(TEST_USERS).find((u) => u.id === id) })
      .compile();
    app = moduleRef.createNestApplication();
    app.use(fakeSession);
    setupApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  describe('Kimlik doğrulama istekleri', () => {
    it('giriş: geçersiz e-posta ve eksik şifre reddedilir', async () => {
      const res = await http().post('/api/v1/auth/login').send({ email: 'gecersiz' }).expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.stringContaining('email'),
          expect.stringContaining('password'),
        ]),
      );
    });

    it.each([
      ['çok kısa', 'Ab1'],
      ['rakam yok', 'sadeceharf'],
      ['harf yok', '12345678'],
    ])('kayıt: zayıf şifre reddedilir (%s)', async (_label, password) => {
      const res = await http()
        .post('/api/v1/auth/register')
        .send({ firstName: 'Ayşe', lastName: 'Yılmaz', email: 'a@example.com', password })
        .expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.stringContaining('password')]),
      );
    });

    it('kayıt: rol gibi tanımsız alanlar gönderilemez (yetki yükseltme denemesi)', async () => {
      const res = await http()
        .post('/api/v1/auth/register')
        .send({
          firstName: 'A',
          lastName: 'B',
          email: 'a@example.com',
          password: 'Guvenli123',
          role: 'EMPLOYEE',
        })
        .expect(400);
      expect(res.body.details).toEqual(expect.arrayContaining([expect.stringContaining('role')]));
    });

    it('oturum yokken /auth/me 401 UNAUTHENTICATED döner', async () => {
      const res = await http().get('/api/v1/auth/me').set('x-test-role', 'ANONYMOUS').expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });

    it('çalışan kaydı: zayıf şifre ve tanımsız alanlar (ör. eski inviteCode, role) reddedilir', async () => {
      const weak = await http()
        .post('/api/v1/auth/register/employee')
        .set('x-test-role', 'ANONYMOUS')
        .send({ email: 'c@banka.com', password: 'kisa' })
        .expect(400);
      expect(weak.body.details).toEqual(
        expect.arrayContaining([expect.stringContaining('password')]),
      );

      const extra = await http()
        .post('/api/v1/auth/register/employee')
        .set('x-test-role', 'ANONYMOUS')
        .send({ email: 'c@banka.com', password: 'Guvenli123', inviteCode: 'x', role: 'EMPLOYEE' })
        .expect(400);
      expect(extra.body.code).toBe('VALIDATION_ERROR');
    });

    it('giriş: geçersiz rol değeri reddedilir', async () => {
      await http()
        .post('/api/v1/auth/login')
        .set('x-test-role', 'ANONYMOUS')
        .send({ email: 'a@example.com', password: 'x', role: 'ADMIN' })
        .expect(400);
    });
  });

  describe('Global giriş ve rol kontrolü (veritabanına gitmeden)', () => {
    it.each([
      ['get', '/api/v1/customers'],
      ['get', '/api/v1/reports/summary'],
      ['post', '/api/v1/transactions/deposit'],
      ['get', '/api/v1/accounts/0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111'],
    ])('oturumsuz %s %s -> 401', async (method, url) => {
      const res = await (http() as unknown as Record<string, (u: string) => request.Test>)
        [method](url)
        .set('x-test-role', 'ANONYMOUS')
        .expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });

    it.each([
      ['get', '/api/v1/customers'],
      ['post', '/api/v1/customers'],
      ['get', '/api/v1/reports/summary'],
      ['get', '/api/v1/reports/periodic'],
      ['get', '/api/v1/reports/transaction-stats'],
      ['patch', '/api/v1/accounts/0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111/status'],
      ['post', '/api/v1/customers/0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111/login'],
    ])('müşteri %s %s -> 403 (sadece çalışan)', async (method, url) => {
      const res = await (http() as unknown as Record<string, (u: string) => request.Test>)
        [method](url)
        .set('x-test-role', 'CUSTOMER')
        .send({})
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it("health endpoint'i herkese açık", async () => {
      // Sahte Prisma'da $queryRaw yok: health "database: down" der ama 401 dönmez
      const res = await http().get('/api/v1/health').set('x-test-role', 'ANONYMOUS');
      expect(res.status).not.toBe(401);
    });
  });

  describe('POST /api/v1/customers', () => {
    it('geçersiz e-postayı reddeder', async () => {
      const res = await http()
        .post('/api/v1/customers')
        .send({ firstName: 'Ayşe', lastName: 'Yılmaz', email: 'gecersiz' })
        .expect(400);

      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details).toEqual(expect.arrayContaining([expect.stringContaining('email')]));
    });

    it('zorunlu alanlar eksikse reddeder', async () => {
      const res = await http().post('/api/v1/customers').send({}).expect(400);
      expect(res.body.details.length).toBeGreaterThanOrEqual(3);
    });

    it('sadece boşluktan oluşan ismi reddeder', async () => {
      await http()
        .post('/api/v1/customers')
        .send({ firstName: '   ', lastName: 'Yılmaz', email: 'a@example.com' })
        .expect(400);
    });

    it('tanımsız alan gönderilirse reddeder (ör. bakiye enjeksiyonu)', async () => {
      const res = await http()
        .post('/api/v1/customers')
        .send({ firstName: 'A', lastName: 'B', email: 'a@example.com', balance: 1000000 })
        .expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.stringContaining('balance')]),
      );
    });

    it('geçersiz telefon formatını reddeder', async () => {
      await http()
        .post('/api/v1/customers')
        .send({ firstName: 'A', lastName: 'B', email: 'a@example.com', phone: '123' })
        .expect(400);
    });
  });

  describe('GET /api/v1/customers', () => {
    it("limit 100'den büyükse reddeder", async () => {
      await http().get('/api/v1/customers?limit=500').expect(400);
    });

    it('page 0 ise reddeder', async () => {
      await http().get('/api/v1/customers?page=0').expect(400);
    });
  });

  describe('UUID parametreleri', () => {
    it.each([
      ['/api/v1/customers/abc'],
      ['/api/v1/accounts/123/balance'],
      ['/api/v1/customers/not-a-uuid/accounts'],
    ])('%s -> 400', async (url) => {
      const res = await http().get(url).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('İşlem istekleri', () => {
    const accountId = '0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111';

    it.each([
      ['negatif tutar', '-10'],
      ['sıfır tutar', '0'],
      ['3 ondalık hane', '10.001'],
      ['metin', 'yüz lira'],
    ])('yüklemede %s reddedilir', async (_label, amount) => {
      const res = await http()
        .post('/api/v1/transactions/deposit')
        .send({ accountId, amount })
        .expect(400);
      expect(res.body.details).toEqual(expect.arrayContaining([expect.stringContaining('amount')]));
    });

    it('transferde hedef hesap eksikse reddeder', async () => {
      await http()
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: accountId, amount: '10' })
        .expect(400);
    });

    it('transferde geçersiz IBAN reddedilir (kontrol hanesi yanlış)', async () => {
      const res = await http()
        .post('/api/v1/transactions/transfer')
        .send({
          sourceAccountId: accountId,
          targetAccountNumber: 'TR330006100519786457841327',
          amount: '10',
        })
        .expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.stringContaining('targetAccountNumber')]),
      );
    });

    it("geçersiz Idempotency-Key header'ını reddeder", async () => {
      const res = await http()
        .post('/api/v1/transactions/withdraw')
        .set('Idempotency-Key', 'kisa')
        .send({ accountId, amount: '10' })
        .expect(400);
      expect(res.body.message).toContain('Idempotency-Key');
    });
  });

  describe('İşlem geçmişi filtreleri', () => {
    const url = '/api/v1/accounts/0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111/transactions';

    it.each([
      ['geçersiz tarih', 'startDate=2026-13-45'],
      ['tarih olmayan değer', 'endDate=dun'],
      ['bilinmeyen işlem türü', 'type=REFUND'],
      ['virgüllü listede bilinmeyen tür', 'type=DEPOSIT,REFUND'],
      ['bilinmeyen durum', 'status=CANCELLED'],
      ['geçersiz yön', 'direction=SIDEWAYS'],
      ['negatif minimum tutar', 'minAmount=-5'],
      ['3 ondalıklı maksimum tutar', 'maxAmount=10.123'],
      ['izin verilmeyen sıralama alanı', 'sortBy=description'],
      ['geçersiz sıralama yönü', 'sortOrder=random'],
    ])('%s reddedilir (%s)', async (_label, qs) => {
      const res = await http().get(`${url}?${qs}`).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Rapor parametreleri', () => {
    it.each([
      ['/api/v1/reports/summary?currency=BTC'],
      ['/api/v1/reports/summary?startDate=2026-12-01&endDate=2026-11-01'],
      ['/api/v1/reports/periodic?period=yearly'],
      ['/api/v1/reports/periodic?accountId=abc'],
      ['/api/v1/reports/periodic?startDate=2020-01-01&endDate=2026-01-01&period=daily'],
      ['/api/v1/reports/transaction-stats?endDate=yarin'],
      ['/api/v1/reports/accounts/not-a-uuid'],
    ])('%s -> 400', async (url) => {
      const res = await http().get(url).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Hesap istekleri', () => {
    const customerId = '6f1c2a3e-1111-4222-8333-944455556666';
    const accountId = '0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111';

    it('desteklenmeyen para birimini reddeder', async () => {
      await http()
        .post(`/api/v1/customers/${customerId}/accounts`)
        .send({ currency: 'BTC' })
        .expect(400);
    });

    it('geçersiz hesap durumunu reddeder', async () => {
      await http()
        .patch(`/api/v1/accounts/${accountId}/status`)
        .send({ status: 'CLOSED' })
        .expect(400);
    });
  });
});

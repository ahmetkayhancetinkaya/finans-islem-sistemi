import request from 'supertest';
import {
  Agent,
  balanceOf,
  createCustomerWithAccounts,
  createTestApp,
  loginAsCustomer,
  TestContext,
} from './helpers';

type Method = 'get' | 'post' | 'patch';

/** Oturumlu veya oturumsuz istemciyle HTTP isteği. */
function call(client: Agent | ReturnType<typeof request>, method: Method, url: string, body = {}) {
  if (method === 'get') return client.get(url);
  return method === 'post' ? client.post(url).send(body) : client.patch(url).send(body);
}

/**
 * Yetkilendirme (gerçek PostgreSQL + Redis): rol kuralları ve sahiplik kuralları.
 * Ayşe ve Mehmet iki ayrı müşteri; Ayşe'nin oturumuyla Mehmet'in verilerine erişim denenir.
 */
describe('Yetkilendirme (gerçek PostgreSQL + Redis)', () => {
  let ctx: TestContext;
  let ayse: Agent;
  let ayseData: Awaited<ReturnType<typeof createCustomerWithAccounts>>;
  let mehmetData: Awaited<ReturnType<typeof createCustomerWithAccounts>>;
  let ayseAcc: string;
  let mehmetAcc: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    ayseData = await createCustomerWithAccounts(ctx, [{ deposit: '500.00' }]);
    mehmetData = await createCustomerWithAccounts(ctx, [{ deposit: '300.00' }]);
    [ayseAcc] = ayseData.accountIds;
    [mehmetAcc] = mehmetData.accountIds;
    ayse = await loginAsCustomer(ctx, ayseData);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('oturumsuz erişim', () => {
    it.each([
      ['get', '/api/v1/customers'],
      ['get', '/api/v1/auth/me'],
      ['post', '/api/v1/transactions/transfer'],
      ['get', '/api/v1/reports/summary'],
    ] as [Method, string][])('%s %s -> 401', async (method, url) => {
      const res = await call(ctx.anon(), method, url).expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('müşteri kendi verisini görür', () => {
    it('kendi müşteri kaydı, hesapları, bakiyesi ve geçmişi', async () => {
      await ayse.get(`/api/v1/customers/${ayseData.customerId}`).expect(200);
      const accounts = await ayse
        .get(`/api/v1/customers/${ayseData.customerId}/accounts`)
        .expect(200);
      expect(accounts.body).toHaveLength(1);
      await ayse.get(`/api/v1/accounts/${ayseAcc}/balance`).expect(200);
      await ayse.get(`/api/v1/accounts/${ayseAcc}/transactions`).expect(200);
      await ayse.get(`/api/v1/reports/accounts/${ayseAcc}`).expect(200);
    });

    it('kendine yeni hesap açabilir', async () => {
      const res = await ayse
        .post(`/api/v1/customers/${ayseData.customerId}/accounts`)
        .send({ currency: 'EUR' })
        .expect(201);
      expect(res.body.customerId).toBe(ayseData.customerId);
    });

    it('/auth/me müşteri bilgisini döner', async () => {
      const me = await ayse.get('/api/v1/auth/me').expect(200);
      expect(me.body).toMatchObject({ role: 'CUSTOMER', customer: { id: ayseData.customerId } });
    });
  });

  describe('müşteri başkasının verisini göremez (404, varlığı bile sızmaz)', () => {
    it.each([
      ['müşteri kaydı', () => `/api/v1/customers/${mehmetData.customerId}`, 'CUSTOMER_NOT_FOUND'],
      [
        'hesap listesi',
        () => `/api/v1/customers/${mehmetData.customerId}/accounts`,
        'CUSTOMER_NOT_FOUND',
      ],
      ['hesap', () => `/api/v1/accounts/${mehmetAcc}`, 'ACCOUNT_NOT_FOUND'],
      ['bakiye', () => `/api/v1/accounts/${mehmetAcc}/balance`, 'ACCOUNT_NOT_FOUND'],
      ['geçmiş', () => `/api/v1/accounts/${mehmetAcc}/transactions`, 'ACCOUNT_NOT_FOUND'],
      ['hesap raporu', () => `/api/v1/reports/accounts/${mehmetAcc}`, 'ACCOUNT_NOT_FOUND'],
    ])('%s', async (_label, url, code) => {
      const res = await ayse.get(url()).expect(404);
      expect(res.body.code).toBe(code);
    });

    it('olmayan hesapla başkasının hesabı aynı cevabı alır', async () => {
      const other = await ayse.get(`/api/v1/accounts/${mehmetAcc}`).expect(404);
      const missing = await ayse
        .get('/api/v1/accounts/00000000-0000-4000-8000-000000000000')
        .expect(404);
      expect(other.body.message).toBe(missing.body.message);
    });

    it('başkası adına hesap açamaz', async () => {
      await ayse.post(`/api/v1/customers/${mehmetData.customerId}/accounts`).send({}).expect(404);
    });
  });

  describe('müşteri yönetim işlemlerini yapamaz (403)', () => {
    it.each([
      ['get', '/api/v1/customers', () => ({})],
      ['get', '/api/v1/reports/summary', () => ({})],
      ['patch', `/api/v1/accounts/ACC/status`, () => ({ status: 'PASSIVE' })],
    ] as [Method, string, () => object][])('%s %s', async (method, url, body) => {
      const res = await call(ayse, method, url.replace('ACC', ayseAcc), body()).expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('müşteri para yatırma / çekme', () => {
    it('kendi hesabına yatırır ve kendi hesabından çeker', async () => {
      const before = await balanceOf(ctx, ayseAcc);
      await ayse
        .post('/api/v1/transactions/deposit')
        .send({ accountId: ayseAcc, amount: '25.00', description: 'Maaş' })
        .expect(201);
      const res = await ayse
        .post('/api/v1/transactions/withdraw')
        .send({ accountId: ayseAcc, amount: '25.00' })
        .expect(201);
      expect(res.body).toMatchObject({ type: 'WITHDRAWAL', status: 'SUCCESS' });
      expect(await balanceOf(ctx, ayseAcc)).toBe(before);

      const me = await ayse.get('/api/v1/auth/me').expect(200);
      const tx = await ctx.prisma.transaction.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(tx.initiatedByUserId).toBe(me.body.id);
    });

    it.each([
      ['deposit', '1000.00'],
      ['withdraw', '1.00'],
    ])('başkasının hesabında %s yapamaz (404, para hareket etmez)', async (op, amount) => {
      const before = await balanceOf(ctx, mehmetAcc);
      const res = await ayse
        .post(`/api/v1/transactions/${op}`)
        .send({ accountId: mehmetAcc, amount })
        .expect(404);
      expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
      expect(await balanceOf(ctx, mehmetAcc)).toBe(before);
    });

    it('bakiyeden fazla çekim FAILED olarak kaydedilir', async () => {
      const res = await ayse
        .post('/api/v1/transactions/withdraw')
        .send({ accountId: ayseAcc, amount: '999999.00' })
        .expect(422);
      expect(res.body.code).toBe('INSUFFICIENT_BALANCE');
    });
  });

  describe('transfer', () => {
    it("kendi hesabından başkasının IBAN'ına gönderir; karşı taraf geçmişinde görür", async () => {
      const res = await ayse
        .post('/api/v1/transactions/transfer')
        .send({
          sourceAccountId: ayseAcc,
          targetAccountNumber: mehmetData.accountNumbers[0].replace(/(.{4})/g, '$1 '),
          amount: '50.00',
          description: 'Kira',
        })
        .expect(201);

      expect(res.body.targetAccountId).toBe(mehmetAcc);
      expect(await balanceOf(ctx, ayseAcc)).toBe('450.00');
      expect(await balanceOf(ctx, mehmetAcc)).toBe('350.00');

      const mehmet = await loginAsCustomer(ctx, mehmetData);
      const history = await mehmet
        .get(`/api/v1/accounts/${mehmetAcc}/transactions?direction=IN&type=TRANSFER`)
        .expect(200);
      expect(history.body.data[0]).toMatchObject({ amount: '50.00', direction: 'IN' });

      // İşlem iki taraf için de görünür
      await ayse.get(`/api/v1/transactions/${res.body.id}`).expect(200);
      await mehmet.get(`/api/v1/transactions/${res.body.id}`).expect(200);
    });

    it('başkasının hesabından gönderemez (404, para hareket etmez)', async () => {
      const res = await ayse
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: mehmetAcc, targetAccountId: ayseAcc, amount: '10.00' })
        .expect(404);
      expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
      expect(await balanceOf(ctx, mehmetAcc)).toBe('350.00');
    });

    it('kendisini ilgilendirmeyen işlemin detayını göremez', async () => {
      const other = await createCustomerWithAccounts(ctx, [{ deposit: '10.00' }]);
      const tx = await ctx.prisma.transaction.findFirstOrThrow({
        where: { targetAccountId: other.accountIds[0] },
      });
      const res = await ayse.get(`/api/v1/transactions/${tx.id}`).expect(404);
      expect(res.body.code).toBe('TRANSACTION_NOT_FOUND');
      await ayse.get(`/api/v1/transactions/reference/${tx.referenceNo}`).expect(404);
    });

    it('işlemi başlatan kullanıcı veritabanına kaydedilir (denetim izi)', async () => {
      const me = await ayse.get('/api/v1/auth/me').expect(200);
      const tx = await ctx.prisma.transaction.findFirstOrThrow({
        where: { sourceAccountId: ayseAcc, type: 'TRANSFER' },
      });
      expect(tx.initiatedByUserId).toBe(me.body.id);
    });

    it("farklı kullanıcıların aynı Idempotency-Key'i birbirini etkilemez", async () => {
      const send = (agent: Agent, from: string, to: string) =>
        agent
          .post('/api/v1/transactions/transfer')
          .set('Idempotency-Key', 'ortak-anahtar-0001')
          .send({ sourceAccountId: from, targetAccountId: to, amount: '1.00' })
          .expect(201);

      const first = await send(ayse, ayseAcc, mehmetAcc);
      const second = await send(ctx.http(), mehmetAcc, ayseAcc);

      expect(second.headers['idempotent-replayed']).toBeUndefined();
      expect(second.body.id).not.toBe(first.body.id);
    });
  });

  describe('çalışan', () => {
    it('şubede açtığı müşteriye giriş bilgisi tanımlar; ikinci kez tanımlayamaz', async () => {
      const branch = await createCustomerWithAccounts(ctx, []);
      await ctx
        .http()
        .post(`/api/v1/customers/${branch.customerId}/login`)
        .send({ password: 'Sube1234' })
        .expect(201);
      await ctx.loginAs(branch.email, 'Sube1234');

      const res = await ctx
        .http()
        .post(`/api/v1/customers/${branch.customerId}/login`)
        .send({ password: 'Baska1234' })
        .expect(409);
      expect(res.body.code).toBe('EMAIL_ALREADY_REGISTERED');
    });

    it('müşterinin e-postasını değiştirince müşteri yeni e-postayla giriş yapar', async () => {
      const c = await createCustomerWithAccounts(ctx, []);
      await loginAsCustomer(ctx, c, 'Eposta123');

      await ctx
        .http()
        .patch(`/api/v1/customers/${c.customerId}`)
        .send({ email: 'yeni.eposta@example.com' })
        .expect(200);

      await ctx.loginAs('yeni.eposta@example.com', 'Eposta123');
      await ctx
        .anon()
        .post('/api/v1/auth/login')
        .send({ email: c.email, password: 'Eposta123' })
        .expect(401);
    });

    it('oturum açıkken devre dışı bırakılan müşteri bir sonraki istekte reddedilir', async () => {
      const c = await createCustomerWithAccounts(ctx, [{}]);
      const agent = await loginAsCustomer(ctx, c, 'Pasif1234');
      await agent.get(`/api/v1/accounts/${c.accountIds[0]}`).expect(200);

      await ctx.prisma.user.update({ where: { email: c.email }, data: { isActive: false } });

      const res = await agent.get(`/api/v1/accounts/${c.accountIds[0]}`).expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('giriş ekranı: müşteri / çalışan seçimi', () => {
    it('müşteri hesabıyla "çalışan" sekmesinden giriş 403 ROLE_MISMATCH', async () => {
      const res = await ctx
        .anon()
        .post('/api/v1/auth/login')
        .send({ email: ayseData.email, password: 'Musteri123', role: 'EMPLOYEE' })
        .expect(403);
      expect(res.body).toMatchObject({
        code: 'ROLE_MISMATCH',
        details: { actualRole: 'CUSTOMER' },
      });
    });

    it('doğru sekmeden giriş başarılı', async () => {
      await ctx
        .anon()
        .post('/api/v1/auth/login')
        .send({ email: ayseData.email, password: 'Musteri123', role: 'CUSTOMER' })
        .expect(200);
    });

    it('çalışan kaydı: davet koduyla olur, yanlış kodla olmaz', async () => {
      const wrong = await ctx
        .anon()
        .post('/api/v1/auth/register/employee')
        .send({
          email: 'yeni.calisan@banka.test',
          password: 'Calisan123',
          inviteCode: 'tahmin-edilen',
        })
        .expect(403);
      expect(wrong.body.code).toBe('INVALID_INVITE_CODE');

      const ok = await ctx
        .anon()
        .post('/api/v1/auth/register/employee')
        .send({
          email: 'yeni.calisan@banka.test',
          password: 'Calisan123',
          inviteCode: 'test-only-invite-code',
        })
        .expect(201);
      expect(ok.body).toMatchObject({ role: 'EMPLOYEE', customer: null });
    });
  });
});

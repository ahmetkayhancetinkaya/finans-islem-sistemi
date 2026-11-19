import { balanceOf, createCustomerWithAccounts, createTestApp, TestContext } from './helpers';

describe('Para akışı ve işlem geçmişi (gerçek PostgreSQL)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('müşteri ve hesap', () => {
    it('aynı e-postayla ikinci müşteri 409 CUSTOMER_EMAIL_EXISTS alır (büyük/küçük harf duyarsız)', async () => {
      const body = { firstName: 'Ayşe', lastName: 'Yılmaz', email: 'ayse.unique@example.com' };
      await ctx.http().post('/api/v1/customers').send(body).expect(201);

      const res = await ctx
        .http()
        .post('/api/v1/customers')
        .send({ ...body, email: 'AYSE.Unique@Example.com' })
        .expect(409);
      expect(res.body.code).toBe('CUSTOMER_EMAIL_EXISTS');
    });

    it('arama ve sayfalama', async () => {
      const res = await ctx.http().get('/api/v1/customers?search=AYSE.UNIQUE&limit=1').expect(200);
      expect(res.body.data[0].email).toBe('ayse.unique@example.com');
      expect(res.body.meta).toMatchObject({ page: 1, limit: 1 });
    });

    it('hesap geçerli IBAN ve sıfır bakiyeyle açılır', async () => {
      const {
        accountIds: [id],
      } = await createCustomerWithAccounts(ctx, [{ currency: 'EUR' }]);
      const res = await ctx.http().get(`/api/v1/accounts/${id}`).expect(200);
      expect(res.body.accountNumber).toMatch(/^TR\d{2}999990\d{16}$/);
      expect(res.body).toMatchObject({ balance: '0.00', currency: 'EUR', status: 'ACTIVE' });
    });
  });

  describe('yükleme, çekme, transfer', () => {
    let a: string;
    let b: string;

    beforeAll(async () => {
      ({
        accountIds: [a, b],
      } = await createCustomerWithAccounts(ctx, [{}, {}]));
    });

    it('uçtan uca akış bakiyeleri ve hareket defterini doğru günceller', async () => {
      await ctx
        .http()
        .post('/api/v1/transactions/deposit')
        .send({ accountId: a, amount: '1000.00' })
        .expect(201);
      await ctx
        .http()
        .post('/api/v1/transactions/withdraw')
        .send({ accountId: a, amount: '150.25' })
        .expect(201);
      const transfer = await ctx
        .http()
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: a, targetAccountId: b, amount: '99.75', description: 'Kira' })
        .expect(201);

      expect(await balanceOf(ctx, a)).toBe('750.00');
      expect(await balanceOf(ctx, b)).toBe('99.75');

      const detail = await ctx.http().get(`/api/v1/transactions/${transfer.body.id}`).expect(200);
      expect(detail.body).toMatchObject({
        status: 'SUCCESS',
        type: 'TRANSFER',
        description: 'Kira',
      });
      expect(detail.body.entries).toHaveLength(2);

      const byRef = await ctx
        .http()
        .get(`/api/v1/transactions/reference/${transfer.body.referenceNo}`)
        .expect(200);
      expect(byRef.body.id).toBe(transfer.body.id);
    });

    it('yetersiz bakiye FAILED olarak kaydedilir ve geçmişte görünür', async () => {
      const res = await ctx
        .http()
        .post('/api/v1/transactions/withdraw')
        .send({ accountId: b, amount: '100.00' })
        .expect(422);
      expect(res.body.code).toBe('INSUFFICIENT_BALANCE');

      const failed = await ctx
        .http()
        .get(`/api/v1/transactions/reference/${res.body.details.referenceNo}`)
        .expect(200);
      expect(failed.body).toMatchObject({ status: 'FAILED', failureCode: 'INSUFFICIENT_BALANCE' });
      expect(failed.body.entries).toEqual([]);
      expect(await balanceOf(ctx, b)).toBe('99.75');
    });

    it('pasif hesap para alamaz; tekrar aktif yapılınca alabilir', async () => {
      await ctx
        .http()
        .patch(`/api/v1/accounts/${b}/status`)
        .send({ status: 'PASSIVE' })
        .expect(200);
      const res = await ctx
        .http()
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: a, targetAccountId: b, amount: '1.00' })
        .expect(422);
      expect(res.body.code).toBe('ACCOUNT_INACTIVE');
      expect(await balanceOf(ctx, a)).toBe('750.00');

      await ctx.http().patch(`/api/v1/accounts/${b}/status`).send({ status: 'ACTIVE' }).expect(200);
      await ctx
        .http()
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: a, targetAccountId: b, amount: '1.00' })
        .expect(201);
    });

    it('farklı para birimli hesaplar arasında transfer reddedilir', async () => {
      const {
        accountIds: [usd],
      } = await createCustomerWithAccounts(ctx, [{ currency: 'USD' }]);
      const res = await ctx
        .http()
        .post('/api/v1/transactions/transfer')
        .send({ sourceAccountId: a, targetAccountId: usd, amount: '1.00' })
        .expect(422);
      expect(res.body.code).toBe('CURRENCY_MISMATCH');
    });

    it('Idempotency-Key ile tekrar edilen istek aynı işlemi döner, para tekrar hareket etmez', async () => {
      const send = () =>
        ctx
          .http()
          .post('/api/v1/transactions/deposit')
          .set('Idempotency-Key', 'idem-flow-test-0001')
          .send({ accountId: b, amount: '5.00' })
          .expect(201);

      const first = await send();
      const second = await send();

      expect(first.headers['idempotent-replayed']).toBeUndefined();
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(second.body.id).toBe(first.body.id);
      expect(await balanceOf(ctx, b)).toBe('105.75');
    });

    describe('işlem geçmişi filtreleri', () => {
      const history = (accountId: string, qs = '') =>
        ctx.http().get(`/api/v1/accounts/${accountId}/transactions${qs}`).expect(200);

      it('hesabın tüm işlemlerini (başarısızlar dahil) en yeniden eskiye listeler', async () => {
        const res = await history(a);
        // a: yükleme, çekme, transfer(B), başarısız transfer(pasif), transfer(B), başarısız transfer(USD)
        expect(res.body.meta.total).toBe(6);
        const dates = res.body.data.map((t: { createdAt: string }) => t.createdAt);
        expect([...dates].sort().reverse()).toEqual(dates);
      });

      it('yön, durum, tür ve tutar filtreleri', async () => {
        // b'ye gelen: 2 başarılı transfer, 1 başarısız transfer (hesap pasifken), 1 yükleme
        expect((await history(b, '?direction=IN')).body.meta.total).toBe(4);
        expect((await history(b, '?direction=OUT')).body.data[0]).toMatchObject({
          status: 'FAILED',
          direction: 'OUT',
        });
        expect((await history(a, '?status=FAILED')).body.meta.total).toBe(2);
        expect((await history(a, '?type=DEPOSIT,WITHDRAWAL')).body.meta.total).toBe(2);
        expect((await history(a, '?minAmount=99.75&maxAmount=150.25')).body.meta.total).toBe(2);
      });

      it('tutara göre sıralama ve sayfalama', async () => {
        const page1 = await history(a, '?sortBy=amount&sortOrder=desc&limit=2&page=1');
        const page2 = await history(a, '?sortBy=amount&sortOrder=desc&limit=2&page=2');
        expect(page1.body.data.map((t: { amount: string }) => t.amount)).toEqual([
          '1000.00',
          '150.25',
        ]);
        expect(page1.body.meta.totalPages).toBe(3);
        const ids = [...page1.body.data, ...page2.body.data].map((t: { id: string }) => t.id);
        expect(new Set(ids).size).toBe(4);
      });

      it('her satır hesabın bakış açısını ve işlem sonrası bakiyeyi taşır', async () => {
        const res = await history(
          a,
          '?type=TRANSFER&status=SUCCESS&sortBy=createdAt&sortOrder=asc',
        );
        expect(res.body.data[0]).toMatchObject({
          direction: 'OUT',
          counterpartyAccountId: b,
          amount: '99.75',
          balanceAfter: '750.00',
        });
      });

      it('gelecekteki bir tarih aralığı boş döner', async () => {
        const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
        expect((await history(a, `?startDate=${tomorrow}`)).body.meta.total).toBe(0);
      });
    });
  });
});

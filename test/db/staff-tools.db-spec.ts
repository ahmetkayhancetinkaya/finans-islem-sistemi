import {
  Agent,
  createCustomerWithAccounts,
  createTestApp,
  loginAsCustomer,
  TestContext,
} from './helpers';

/** Çalışan paneli ve müşteri transfer ekranının ihtiyaç duyduğu endpoint'ler. */
describe('Panel endpointleri (gerçek PostgreSQL)', () => {
  let ctx: TestContext;
  let ayse: Awaited<ReturnType<typeof createCustomerWithAccounts>>;
  let mehmet: Awaited<ReturnType<typeof createCustomerWithAccounts>>;
  let ayseAgent: Agent;
  let transferRef: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    ayse = await createCustomerWithAccounts(ctx, [{ deposit: '1000.00' }]);
    mehmet = await createCustomerWithAccounts(ctx, [{ deposit: '50.00' }]);
    await ctx.prisma.customer.update({
      where: { id: mehmet.customerId },
      data: { firstName: 'Mehmet', lastName: 'Kaya' },
    });
    ayseAgent = await loginAsCustomer(ctx, ayse);

    const transfer = await ayseAgent
      .post('/api/v1/transactions/transfer')
      .send({
        sourceAccountId: ayse.accountIds[0],
        targetAccountNumber: mehmet.accountNumbers[0],
        amount: '125.50',
      })
      .expect(201);
    transferRef = transfer.body.referenceNo;
    await ctx
      .http()
      .post('/api/v1/transactions/withdraw')
      .send({ accountId: mehmet.accountIds[0], amount: '9999.00' })
      .expect(422);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('GET /transactions (tüm işlemler)', () => {
    it('çalışan tüm işlemleri, taraf bilgileriyle görür', async () => {
      const res = await ctx.http().get('/api/v1/transactions?type=TRANSFER').expect(200);

      expect(res.body.meta.total).toBe(1);
      expect(res.body.data[0]).toMatchObject({
        referenceNo: transferRef,
        amount: '125.50',
        source: { accountId: ayse.accountIds[0], accountNumber: ayse.accountNumbers[0] },
        target: { accountNumber: mehmet.accountNumbers[0], ownerName: 'Mehmet Kaya' },
      });
    });

    it('işlem numarası ve IBAN ile arama', async () => {
      const byRef = await ctx.http().get(`/api/v1/transactions?search=${transferRef}`).expect(200);
      expect(byRef.body.data.map((t: { referenceNo: string }) => t.referenceNo)).toEqual([
        transferRef,
      ]);

      const byIban = await ctx
        .http()
        .get(`/api/v1/transactions?search=${mehmet.accountNumbers[0]}`)
        .expect(200);
      // Mehmet'in hesabı: açılış yüklemesi, gelen transfer, başarısız çekim
      expect(byIban.body.meta.total).toBe(3);
    });

    it('durum ve tutar filtreleri', async () => {
      const failed = await ctx.http().get('/api/v1/transactions?status=FAILED').expect(200);
      expect(failed.body.data).toHaveLength(1);
      expect(failed.body.data[0]).toMatchObject({
        type: 'WITHDRAWAL',
        failureCode: 'INSUFFICIENT_BALANCE',
        target: null,
      });

      const big = await ctx
        .http()
        .get('/api/v1/transactions?minAmount=500&status=SUCCESS')
        .expect(200);
      expect(big.body.data.map((t: { amount: string }) => t.amount)).toEqual(['1000.00']);
    });

    it('müşteri tüm işlemleri listeleyemez', async () => {
      await ayseAgent.get('/api/v1/transactions').expect(403);
    });
  });

  describe('GET /accounts/lookup (IBAN ile sorgulama)', () => {
    it('çalışan tam bilgiyi görür (boşluklu IBAN kabul edilir)', async () => {
      const spaced = mehmet.accountNumbers[0].replace(/(.{4})/g, '$1 ');
      const res = await ctx
        .http()
        .get('/api/v1/accounts/lookup')
        .query({ accountNumber: spaced })
        .expect(200);

      expect(res.body).toEqual({
        accountNumber: mehmet.accountNumbers[0],
        currency: 'TRY',
        ownerName: 'Mehmet Kaya',
        isOwn: false,
        accountName: null,
        accountId: mehmet.accountIds[0],
        customerId: mehmet.customerId,
        status: 'ACTIVE',
      });
    });

    it('müşteri sadece para birimini ve maskelenmiş adı görür', async () => {
      const res = await ayseAgent
        .get('/api/v1/accounts/lookup')
        .query({ accountNumber: mehmet.accountNumbers[0] })
        .expect(200);

      expect(res.body).toEqual({
        accountNumber: mehmet.accountNumbers[0],
        currency: 'TRY',
        ownerName: 'Me**** Ka**',
        isOwn: false,
      });
    });

    it('geçersiz IBAN 400, kayıtlı olmayan geçerli IBAN 404', async () => {
      await ctx.http().get('/api/v1/accounts/lookup?accountNumber=TR123').expect(400);
      const res = await ctx
        .http()
        .get('/api/v1/accounts/lookup?accountNumber=TR330006100519786457841326')
        .expect(404);
      expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
    });
  });

  it("ekstre karşı tarafın IBAN'ını ve adını içerir", async () => {
    const res = await ayseAgent
      .get(`/api/v1/accounts/${ayse.accountIds[0]}/transactions?type=TRANSFER`)
      .expect(200);
    expect(res.body.data[0]).toMatchObject({
      direction: 'OUT',
      counterpartyAccountNumber: mehmet.accountNumbers[0],
      counterpartyName: 'Mehmet Kaya',
    });
  });

  it('müşteri detayında giriş bilgisi olup olmadığı görünür', async () => {
    const withLogin = await ctx.http().get(`/api/v1/customers/${ayse.customerId}`).expect(200);
    const withoutLogin = await ctx.http().get(`/api/v1/customers/${mehmet.customerId}`).expect(200);
    expect(withLogin.body.hasLogin).toBe(true);
    expect(withoutLogin.body.hasLogin).toBe(false);

    const list = await ctx.http().get('/api/v1/customers?limit=100').expect(200);
    const row = list.body.data.find((c: { id: string }) => c.id === ayse.customerId);
    expect(row.hasLogin).toBe(true);
  });
});

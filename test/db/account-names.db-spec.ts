import {
  Agent,
  createCustomerWithAccounts,
  createTestApp,
  loginAsCustomer,
  TestContext,
} from './helpers';

/**
 * Hesap adları (gerçek PostgreSQL + Redis): müşteri hesaplarına ad verir; kendi hesapları arası
 * transferde karşı hesap "kendisi" olarak ve adıyla görünür. Başkasının hesap adı hiçbir yerde
 * görünmez.
 */
describe('Hesap adları', () => {
  let ctx: TestContext;
  let ayse: Agent;
  let ayseData: Awaited<ReturnType<typeof createCustomerWithAccounts>>;
  let mehmetData: Awaited<ReturnType<typeof createCustomerWithAccounts>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    ayseData = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]);
    mehmetData = await createCustomerWithAccounts(ctx, [{}]);
    ayse = await loginAsCustomer(ctx, ayseData);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('hesap açarken ad verir (boşluklar kırpılır), sonra değiştirir ve kaldırır', async () => {
    const created = await ayse
      .post(`/api/v1/customers/${ayseData.customerId}/accounts`)
      .send({ currency: 'TRY', name: '  Tatil   birikimi ' })
      .expect(201);
    expect(created.body.name).toBe('Tatil birikimi');

    const renamed = await ayse
      .patch(`/api/v1/accounts/${created.body.id}`)
      .send({ name: 'Birikim' })
      .expect(200);
    expect(renamed.body.name).toBe('Birikim');

    const cleared = await ayse
      .patch(`/api/v1/accounts/${created.body.id}`)
      .send({ name: '   ' })
      .expect(200);
    expect(cleared.body.name).toBeNull();
  });

  it('40 karakterden uzun ad ve tanımsız alan reddedilir', async () => {
    const [id] = ayseData.accountIds;
    const long = await ayse
      .patch(`/api/v1/accounts/${id}`)
      .send({ name: 'x'.repeat(41) })
      .expect(400);
    expect(long.body.code).toBe('VALIDATION_ERROR');
    await ayse.patch(`/api/v1/accounts/${id}`).send({ name: 'A', balance: '1' }).expect(400);
  });

  it('başkasının hesabına ad veremez (404)', async () => {
    const res = await ayse
      .patch(`/api/v1/accounts/${mehmetData.accountIds[0]}`)
      .send({ name: 'Benim' })
      .expect(404);
    expect(res.body.code).toBe('ACCOUNT_NOT_FOUND');
  });

  it('IBAN sorgusu: kendi hesabında tam ad + hesap adı, başkasında maskeli ad ve hesap adı yok', async () => {
    const [id] = ayseData.accountIds;
    await ayse.patch(`/api/v1/accounts/${id}`).send({ name: 'Vadesiz' }).expect(200);
    await ctx
      .http()
      .patch(`/api/v1/accounts/${mehmetData.accountIds[0]}`)
      .send({ name: 'Gizli hesap' })
      .expect(200);

    const own = await ayse
      .get(`/api/v1/accounts/lookup?accountNumber=${ayseData.accountNumbers[0]}`)
      .expect(200);
    expect(own.body).toMatchObject({
      isOwn: true,
      ownerName: 'Test Kullanıcı',
      accountName: 'Vadesiz',
    });

    const other = await ayse
      .get(`/api/v1/accounts/lookup?accountNumber=${mehmetData.accountNumbers[0]}`)
      .expect(200);
    expect(other.body).toMatchObject({ isOwn: false, ownerName: 'Te** Ku*******' });
    expect(other.body).not.toHaveProperty('accountName');
  });

  it('kendi hesapları arası transfer iki tarafta da "kendisi" olarak ve hesap adıyla görünür', async () => {
    const savings = await ayse
      .post(`/api/v1/customers/${ayseData.customerId}/accounts`)
      .send({ name: 'Kumbara' })
      .expect(201);
    const [main] = ayseData.accountIds;

    await ayse
      .post('/api/v1/transactions/transfer')
      .send({ sourceAccountId: main, targetAccountId: savings.body.id, amount: '10.00' })
      .expect(201);
    await ayse
      .post('/api/v1/transactions/transfer')
      .send({ sourceAccountId: main, targetAccountId: mehmetData.accountIds[0], amount: '1.00' })
      .expect(201);

    const out = await ayse.get(`/api/v1/accounts/${main}/transactions?type=TRANSFER`).expect(200);
    const toSavings = out.body.data.find(
      (t: { counterpartyAccountId: string }) => t.counterpartyAccountId === savings.body.id,
    );
    const toMehmet = out.body.data.find(
      (t: { counterpartyAccountId: string }) =>
        t.counterpartyAccountId === mehmetData.accountIds[0],
    );
    expect(toSavings).toMatchObject({
      counterpartyIsOwn: true,
      counterpartyAccountName: 'Kumbara',
    });
    expect(toMehmet).toMatchObject({ counterpartyIsOwn: false, counterpartyAccountName: null });

    const incoming = await ayse.get(`/api/v1/accounts/${savings.body.id}/transactions`).expect(200);
    expect(incoming.body.data[0]).toMatchObject({
      direction: 'IN',
      counterpartyIsOwn: true,
      counterpartyAccountName: 'Vadesiz',
    });
  });
});

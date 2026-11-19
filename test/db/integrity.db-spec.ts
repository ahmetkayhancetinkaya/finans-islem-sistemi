import { createCustomerWithAccounts, createTestApp, TestContext } from './helpers';

/**
 * Veritabanı seviyesindeki bütünlük kurallarının (CHECK kısıtları ve trigger'lar) gerçekten
 * çalıştığını doğrular. Uygulama katmanı atlanıp doğrudan SQL gönderilir: "biri veritabanına
 * doğrudan bağlansa bile geçmiş bozulamaz" iddiasının kanıtı.
 */
describe('Veritabanı bütünlük kuralları (gerçek PostgreSQL)', () => {
  let ctx: TestContext;
  let accountId: string;
  let transactionId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    ({
      accountIds: [accountId],
    } = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]));
    const tx = await ctx.prisma.transaction.findFirstOrThrow({
      where: { targetAccountId: accountId },
    });
    transactionId = tx.id;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const sql = (query: string, ...params: unknown[]) =>
    ctx.prisma.$executeRawUnsafe(query, ...params);

  describe('ledger_entries (append-only)', () => {
    it('güncellenemez', async () => {
      await expect(
        sql('UPDATE ledger_entries SET amount = 1 WHERE account_id = $1::uuid', accountId),
      ).rejects.toThrow(/append-only/);
    });

    it('silinemez', async () => {
      await expect(
        sql('DELETE FROM ledger_entries WHERE account_id = $1::uuid', accountId),
      ).rejects.toThrow(/append-only/);
    });
  });

  describe('transactions', () => {
    it('silinemez', async () => {
      await expect(
        sql('DELETE FROM transactions WHERE id = $1::uuid', transactionId),
      ).rejects.toThrow(/silinemez/);
    });

    it('tutarı değiştirilemez', async () => {
      await expect(
        sql('UPDATE transactions SET amount = 999 WHERE id = $1::uuid', transactionId),
      ).rejects.toThrow(/değişmez alanları/);
    });

    it('sonuçlanmış işlemin durumu değiştirilemez', async () => {
      await expect(
        sql("UPDATE transactions SET status = 'FAILED' WHERE id = $1::uuid", transactionId),
      ).rejects.toThrow(/SUCCESS -> FAILED/);
    });

    it('PENDING işlem bir kez sonuçlandırılabilir, sonra kilitlenir', async () => {
      const [{ id }] = await ctx.prisma.$queryRawUnsafe<{ id: string }[]>(
        `INSERT INTO transactions (id, reference_no, type, status, amount, currency, target_account_id)
         VALUES (gen_random_uuid(), 'TRX-20260101-PENDINGTST', 'DEPOSIT', 'PENDING', 10, 'TRY', $1::uuid)
         RETURNING id`,
        accountId,
      );

      await expect(
        sql(
          "UPDATE transactions SET status = 'FAILED', failure_code = 'TEST' WHERE id = $1::uuid",
          id,
        ),
      ).resolves.toBe(1);
      await expect(
        sql("UPDATE transactions SET status = 'SUCCESS' WHERE id = $1::uuid", id),
      ).rejects.toThrow(/FAILED -> SUCCESS/);
    });

    it('işlem türüyle uyumsuz hesap alanlarını reddeder (yüklemede kaynak hesap olamaz)', async () => {
      await expect(
        sql(
          `INSERT INTO transactions (id, reference_no, type, amount, currency, source_account_id, target_account_id)
           VALUES (gen_random_uuid(), 'TRX-20260101-CHECKTEST1', 'DEPOSIT', 10, 'TRY', $1::uuid, $1::uuid)`,
          accountId,
        ),
      ).rejects.toThrow(/transactions_accounts_by_type/);
    });

    it('sıfır veya negatif tutarı reddeder', async () => {
      await expect(
        sql(
          `INSERT INTO transactions (id, reference_no, type, amount, currency, target_account_id)
           VALUES (gen_random_uuid(), 'TRX-20260101-CHECKTEST2', 'DEPOSIT', 0, 'TRY', $1::uuid)`,
          accountId,
        ),
      ).rejects.toThrow(/transactions_amount_positive/);
    });
  });

  describe('accounts', () => {
    it('bakiye eksiye düşürülemez', async () => {
      await expect(
        sql('UPDATE accounts SET balance = -0.01 WHERE id = $1::uuid', accountId),
      ).rejects.toThrow(/accounts_balance_non_negative/);
    });

    it('işlemi olan hesap silinemez (ON DELETE RESTRICT)', async () => {
      await expect(sql('DELETE FROM accounts WHERE id = $1::uuid', accountId)).rejects.toThrow(
        /foreign key|violates/i,
      );
    });
  });
});

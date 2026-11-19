import { TransactionStatus, TransactionType } from '@prisma/client';
import {
  PENDING_TIMEOUT_MS,
  PendingSweeperService,
} from '../../src/transactions/records/pending-sweeper.service';
import { balanceOf, createCustomerWithAccounts, createTestApp, TestContext } from './helpers';

/**
 * Takılı kalan PENDING işlemlerin kapatılması (gerçek PostgreSQL).
 * Uygulama PENDING kaydından sonra, para hareketinden önce çökmüş gibi kayıtlar elle oluşturulur.
 */
describe('Takılı kalan PENDING işlemler', () => {
  let ctx: TestContext;
  let sweeper: PendingSweeperService;
  let accountId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    sweeper = ctx.app.get(PendingSweeperService);
    const data = await createCustomerWithAccounts(ctx, [{ deposit: '100.00' }]);
    [accountId] = data.accountIds;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const pendingDeposit = (ageMs: number, ref: string) =>
    ctx.prisma.transaction.create({
      data: {
        referenceNo: ref,
        type: TransactionType.DEPOSIT,
        amount: '50.00',
        currency: 'TRY',
        targetAccountId: accountId,
        createdAt: new Date(Date.now() - ageMs),
      },
    });

  it('süresi geçen PENDING işlemi FAILED (PROCESSING_TIMEOUT) yapar, yenisine dokunmaz', async () => {
    const stale = await pendingDeposit(PENDING_TIMEOUT_MS + 60_000, 'TRX-TEST-STALE0001');
    const fresh = await pendingDeposit(5_000, 'TRX-TEST-FRESH0001');

    expect(await sweeper.sweep()).toBe(1);

    const closed = await ctx.prisma.transaction.findUniqueOrThrow({ where: { id: stale.id } });
    expect(closed).toMatchObject({
      status: TransactionStatus.FAILED,
      failureCode: 'PROCESSING_TIMEOUT',
    });
    expect(closed.completedAt).not.toBeNull();

    const untouched = await ctx.prisma.transaction.findUniqueOrThrow({ where: { id: fresh.id } });
    expect(untouched.status).toBe(TransactionStatus.PENDING);

    // Para hareket etmedi
    expect(await balanceOf(ctx, accountId)).toBe('100.00');
    // İkinci çalıştırma kapatacak bir şey bulmaz (birden fazla kopya aynı anda çalıştırsa da güvenli)
    expect(await sweeper.sweep()).toBe(0);
  });

  it('kapatılan işlem sonradan SUCCESS yapılamaz (geç kalan transaction reddedilir)', async () => {
    const stale = await pendingDeposit(PENDING_TIMEOUT_MS + 60_000, 'TRX-TEST-STALE0002');
    await sweeper.sweep();
    await expect(
      ctx.prisma.transaction.update({
        where: { id: stale.id },
        data: { status: TransactionStatus.SUCCESS },
      }),
    ).rejects.toThrow(/Sonuçlanmış işlemin durumu değiştirilemez/);
  });
});

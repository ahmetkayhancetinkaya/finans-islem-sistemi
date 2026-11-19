import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { hashPassword } from '../../src/auth/password';
import { setupApp } from '../../src/common/setup-app';
import { setupSession } from '../../src/common/setup-session';
import { initTracing } from '../../src/tracing/init-tracing';
import { traceMiddleware } from '../../src/tracing/trace.middleware';
import { PrismaService } from '../../src/prisma/prisma.service';
import { REDIS_CLIENT, RedisClient } from '../../src/redis/redis.constants';

export type Agent = ReturnType<typeof request.agent>;

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  redis: RedisClient;
  /** Giriş yapmış banka çalışanı (çerezleri kendisi taşır) */
  http: () => Agent;
  /** Oturumsuz istek */
  anon: () => ReturnType<typeof request>;
  /** Verilen bilgilerle giriş yapmış yeni bir istemci */
  loginAs: (email: string, password: string) => Promise<Agent>;
}

export const TEST_EMPLOYEE = { email: 'test-calisan@banka.test', password: 'Calisan123' };

/**
 * Gerçek veritabanına ve Redis'e bağlı, üretimdeki ayarlarla aynı uygulamayı başlatır.
 * Test veritabanı ve Redis boşaltılır, bir banka çalışanı oluşturulup giriş yapılır.
 */
export async function createTestApp(options: { tracing?: boolean } = {}): Promise<TestContext> {
  // PrismaClient oluşmadan önce: motor SQL span'lerini ancak böyle üretir
  if (options.tracing) initTracing();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  if (options.tracing) app.use(traceMiddleware);
  setupSession(app);
  setupApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  const redis = app.get<RedisClient>(REDIS_CLIENT);
  await resetDatabase(prisma);
  await resetRedis(redis);
  await prisma.user.create({
    data: {
      email: TEST_EMPLOYEE.email,
      passwordHash: await hashPassword(TEST_EMPLOYEE.password),
      role: UserRole.EMPLOYEE,
    },
  });

  const server = app.getHttpServer();
  const loginAs = async (email: string, password: string): Promise<Agent> => {
    const agent = request.agent(server);
    await agent.post('/api/v1/auth/login').send({ email, password }).expect(200);
    return agent;
  };
  const employee = await loginAs(TEST_EMPLOYEE.email, TEST_EMPLOYEE.password);

  return {
    app,
    prisma,
    redis,
    http: () => employee,
    anon: () => request(server),
    loginAs,
  };
}

/**
 * Tüm tabloları boşaltır. TRUNCATE satır bazlı trigger'ları tetiklemez; bu yüzden
 * "silinemez" kuralına takılmadan test verisi temizlenebilir. (Uygulama hiçbir yerde
 * TRUNCATE kullanmaz.)
 */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE ledger_entries, transactions, accounts, users, customers RESTART IDENTITY CASCADE',
  );
}

/** Test Redis veritabanını boşaltır (oturumlar, sayaçlar). Sadece test için ayrılmış DB'de çalışır. */
export async function resetRedis(redis: RedisClient): Promise<void> {
  await redis.flushDb();
}

let emailSeq = 0;

/** Çalışan olarak müşteri ve istenen sayıda hesap oluşturur; id'leri ve hesap numaralarını döner. */
export async function createCustomerWithAccounts(
  ctx: TestContext,
  accounts: { currency?: string; deposit?: string }[],
): Promise<{ customerId: string; email: string; accountIds: string[]; accountNumbers: string[] }> {
  const email = `test${++emailSeq}-${Date.now()}@example.com`;
  const customer = await ctx
    .http()
    .post('/api/v1/customers')
    .send({ firstName: 'Test', lastName: 'Kullanıcı', email })
    .expect(201);

  const accountIds: string[] = [];
  const accountNumbers: string[] = [];
  for (const spec of accounts) {
    const account = await ctx
      .http()
      .post(`/api/v1/customers/${customer.body.id}/accounts`)
      .send(spec.currency ? { currency: spec.currency } : {})
      .expect(201);
    accountIds.push(account.body.id);
    accountNumbers.push(account.body.accountNumber);

    if (spec.deposit) {
      await ctx
        .http()
        .post('/api/v1/transactions/deposit')
        .send({ accountId: account.body.id, amount: spec.deposit })
        .expect(201);
    }
  }
  return { customerId: customer.body.id, email, accountIds, accountNumbers };
}

/** Müşteriye çalışan eliyle giriş bilgisi tanımlar ve o müşteri olarak giriş yapar. */
export async function loginAsCustomer(
  ctx: TestContext,
  customer: { customerId: string; email: string },
  password = 'Musteri123',
): Promise<Agent> {
  await ctx
    .http()
    .post(`/api/v1/customers/${customer.customerId}/login`)
    .send({ password })
    .expect(201);
  return ctx.loginAs(customer.email, password);
}

export async function balanceOf(ctx: TestContext, accountId: string): Promise<string> {
  const res = await ctx.http().get(`/api/v1/accounts/${accountId}/balance`).expect(200);
  return res.body.balance;
}

import { PrismaService } from '../prisma/prisma.service';
import { RedisClient } from '../redis/redis.constants';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const build = (db: () => Promise<unknown>, redis: () => Promise<unknown>) =>
    new HealthService(
      { $queryRaw: jest.fn(db) } as unknown as PrismaService,
      { ping: jest.fn(redis) } as unknown as RedisClient,
    );

  it('iki bağımlılık da cevap verirse ok', async () => {
    const report = await build(
      () => Promise.resolve(1),
      () => Promise.resolve('PONG'),
    ).check();
    expect(report).toMatchObject({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('biri hata verirse error ve hangisinin düştüğünü gösterir', async () => {
    const report = await build(
      () => Promise.reject(new Error('down')),
      () => Promise.resolve('PONG'),
    ).check();
    expect(report).toMatchObject({ status: 'error', checks: { database: 'down', redis: 'up' } });
  });

  it('cevap vermeyen bağımlılık 2 saniyede "down" sayılır, istek asılı kalmaz', async () => {
    jest.useFakeTimers();
    try {
      const pending = build(
        () => Promise.resolve(1),
        () => new Promise(() => undefined),
      ).check();
      await jest.advanceTimersByTimeAsync(2_000);
      await expect(pending).resolves.toMatchObject({ checks: { redis: 'down' } });
    } finally {
      jest.useRealTimers();
    }
  });
});

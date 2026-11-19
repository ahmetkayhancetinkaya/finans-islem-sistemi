import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/common/setup-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';
import { createOfflineRedis } from './support/offline-redis';

/** Health endpoint'i: veritabanı ve Redis durumunu yansıtır (bağımlılıklar sahte). */
describe('Health (e2e)', () => {
  const start = async (deps: { dbFails?: boolean; redisFails?: boolean }) => {
    const prisma = {
      $queryRaw: jest.fn(() =>
        deps.dbFails
          ? Promise.reject(new Error('db kapalı'))
          : Promise.resolve([{ '?column?': 1 }]),
      ),
      onModuleDestroy: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(REDIS_CLIENT)
      .useValue(createOfflineRedis({ pingFails: deps.redisFails }))
      .compile();
    const app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    return app;
  };

  let app: INestApplication;
  afterEach(async () => {
    await app?.close();
  });

  it('tüm bağımlılıklar çalışıyorsa 200 ok', async () => {
    app = await start({});
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('Redis kapalıysa 503 ve hangi bağımlılığın düştüğünü söyler', async () => {
    app = await start({ redisFails: true });
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(503);
    expect(res.body).toMatchObject({ status: 'error', checks: { database: 'up', redis: 'down' } });
  });

  it('veritabanı kapalıysa 503', async () => {
    app = await start({ dbFails: true });
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(503);
    expect(res.body.checks.database).toBe('down');
  });

  it('bilinmeyen endpoint standart hata formatında 404 döner', async () => {
    app = await start({});
    const res = await request(app.getHttpServer()).get('/api/v1/yok').expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND', path: '/api/v1/yok' });
  });
});

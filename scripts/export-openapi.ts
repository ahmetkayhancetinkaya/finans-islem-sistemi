/**
 * OpenAPI (Swagger) dokümanını docs/openapi.json dosyasına yazar.
 * Uygulamayı HTTP sunucusu açmadan, veritabanına ve Redis'e bağlanmadan ayağa kaldırır.
 *
 * Kullanım: npm run docs:openapi
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from '../src/app.module';
import { buildOpenApiDocument, setupApp } from '../src/common/setup-app';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

async function main(): Promise<void> {
  // Bağlantı adresleri test ortamında zorunlu değildir; bu script hiç sorgu atmaz
  // (Prisma bağlantıyı ilk sorguda açar) ve Redis yerine boş bir nesne kullanır.
  process.env.NODE_ENV = 'test';

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REDIS_CLIENT)
    .useValue({ isOpen: false })
    .compile();
  const app = moduleRef.createNestApplication({ logger: ['error', 'warn'] });
  setupApp(app);
  await app.init();

  const document = buildOpenApiDocument(app);
  const outDir = join(__dirname, '..', 'docs');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'openapi.json'), JSON.stringify(document, null, 2) + '\n');

  await app.close();
  const count = Object.values(document.paths).reduce((n, p) => n + Object.keys(p).length, 0);
  console.log(`docs/openapi.json yazıldı (${count} endpoint)`);
}

void main();

import { config, parse } from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');

/**
 * Gerçek veritabanı testlerinin ortamını hazırlar.
 *
 * Test bağlantıları .env.test dosyasından (veya CI'da doğrudan ortam değişkenlerinden)
 * TEST_DATABASE_URL / TEST_REDIS_URL olarak okunur ve uygulamanın beklediği
 * DATABASE_URL / REDIS_URL değişkenlerine kopyalanır.
 *
 * Güvenlik: testler tabloları ve Redis anahtarlarını boşalttığı için, test bağlantıları
 * geliştirme ortamıyla (.env) aynıysa testler hiç başlamaz.
 */
export function loadTestEnv(): void {
  config({ path: join(ROOT, '.env.test'), quiet: true });

  const testDbUrl = required('TEST_DATABASE_URL');
  const testRedisUrl = required('TEST_REDIS_URL');

  const devEnvPath = join(ROOT, '.env');
  if (existsSync(devEnvPath)) {
    const dev = parse(readFileSync(devEnvPath));
    assertDifferent('veritabanı', dev.DATABASE_URL, testDbUrl);
    assertDifferent('Redis', dev.REDIS_URL, testRedisUrl);
  }

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = testDbUrl;
  process.env.REDIS_URL = testRedisUrl;
  process.env.SESSION_SECRET = 'test-only-session-secret-32-characters-long';
  process.env.EMPLOYEE_INVITE_CODE = 'test-only-invite-code';
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} tanımlı değil. .env.test.example dosyasını .env.test olarak kopyalayın.`,
    );
  }
  return value;
}

function assertDifferent(label: string, devUrl: string | undefined, testUrl: string): void {
  if (devUrl && normalize(devUrl) === normalize(testUrl)) {
    throw new Error(
      `Test ${label} bağlantısı geliştirme ortamıyla aynı! Testler tüm veriyi siler; ` +
        '.env.test içinde farklı bir veritabanı kullanın.',
    );
  }
}

/** Sorgu parametreleri ve sondaki eğik çizgi farklı olsa da aynı veritabanını yakalamak için. */
function normalize(url: string): string {
  return url.split('?')[0].replace(/\/+$/, '').toLowerCase();
}

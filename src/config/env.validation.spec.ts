import 'reflect-metadata';
import { validateEnv } from './env.validation';

/** Geliştirme/üretim ortamında açılış için gereken asgari geçerli ayarlar. */
const VALID = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/finans',
  REDIS_URL: 'redis://:pass@localhost:6379/0',
  SESSION_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it.each(['DATABASE_URL', 'REDIS_URL', 'SESSION_SECRET'])(
    'geliştirme ortamında %s zorunludur',
    (key) => {
      const env: Record<string, string> = { ...VALID, NODE_ENV: 'development' };
      delete env[key];
      expect(() => validateEnv(env)).toThrow(key);
    },
  );

  it('test ortamında bağlantılar olmadan da açılır', () => {
    expect(() => validateEnv({ NODE_ENV: 'test' })).not.toThrow();
  });

  it('test ortamında verilen değer yine de doğrulanır', () => {
    expect(() => validateEnv({ NODE_ENV: 'test', REDIS_URL: 'http://x' })).toThrow('REDIS_URL');
  });

  it('yanlış şemalı bağlantı adreslerini reddeder', () => {
    expect(() => validateEnv({ ...VALID, DATABASE_URL: 'mysql://x@y/z' })).toThrow('DATABASE_URL');
    expect(() => validateEnv({ ...VALID, REDIS_URL: 'memcached://x' })).toThrow('REDIS_URL');
  });

  it("32 karakterden kısa SESSION_SECRET'ı reddeder", () => {
    expect(() => validateEnv({ ...VALID, SESSION_SECRET: 'kisa' })).toThrow('SESSION_SECRET');
  });

  it("PORT'u sayıya çevirir ve varsayılanları uygular", () => {
    const env = validateEnv({ ...VALID, NODE_ENV: 'production', PORT: '8080' });
    expect(env.PORT).toBe(8080);
    expect(env.SESSION_TTL_MINUTES).toBe(30);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(validateEnv(VALID).NODE_ENV).toBe('development');
  });

  it('COOKIE_SECURE sadece "true" ise açılır ("false" metni true sayılmaz)', () => {
    expect(validateEnv({ ...VALID, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(validateEnv({ ...VALID, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
  });

  it('geçersiz PORT ve oturum süresini reddeder', () => {
    expect(() => validateEnv({ ...VALID, PORT: '70000' })).toThrow('PORT');
    expect(() => validateEnv({ ...VALID, SESSION_TTL_MINUTES: '0' })).toThrow(
      'SESSION_TTL_MINUTES',
    );
  });

  it("boş EMPLOYEE_INVITE_CODE tanımsız sayılır (compose'da boş bırakılabilir)", () => {
    expect(
      validateEnv({ ...VALID, EMPLOYEE_INVITE_CODE: '' }).EMPLOYEE_INVITE_CODE,
    ).toBeUndefined();
    expect(() => validateEnv({ ...VALID, EMPLOYEE_INVITE_CODE: 'kisa' })).toThrow(
      'EMPLOYEE_INVITE_CODE',
    );
  });
});

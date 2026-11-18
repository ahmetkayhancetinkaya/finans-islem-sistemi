import { getDummyHash, hashPassword, verifyPassword } from './password';

describe('password', () => {
  it("argon2id ile hash'ler ve aynı şifre için her seferinde farklı (tuzlu) hash üretir", async () => {
    const a = await hashPassword('Guvenli123');
    const b = await hashPassword('Guvenli123');

    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('Guvenli123');
  });

  it('doğru şifreyi kabul eder, yanlışı reddeder', async () => {
    const hash = await hashPassword('Guvenli123');
    await expect(verifyPassword(hash, 'Guvenli123')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'guvenli123')).resolves.toBe(false);
  });

  it("bozuk hash'te hata fırlatmak yerine false döner", async () => {
    await expect(verifyPassword('bozuk-hash', 'herhangi')).resolves.toBe(false);
  });

  it("sahte hash tek sefer üretilir ve gerçek bir argon2 hash'idir", async () => {
    const first = await getDummyHash();
    expect(await getDummyHash()).toBe(first);
    expect(first).toMatch(/^\$argon2id\$/);
  });
});

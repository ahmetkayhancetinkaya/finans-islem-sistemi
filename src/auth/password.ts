import * as argon2 from 'argon2';

/**
 * Şifre hash'leme: argon2id (OWASP'ın şifre saklama için ilk önerisi).
 * Parametreler OWASP Password Storage Cheat Sheet'teki önerilen asgari ayardır:
 * 19 MiB bellek, 2 iterasyon, 1 paralellik. Bellek ihtiyacı, ekran kartıyla toplu tahmin
 * saldırılarını pahalı hale getirir.
 */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false; // bozuk/uyumsuz hash: giriş başarısız sayılır
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Kayıtlı olmayan e-postayla giriş denemesinde de bir hash doğrulaması yapılması için
 * kullanılan sahte hash. Böylece "kullanıcı yok" cevabı, "şifre yanlış" cevabından daha
 * hızlı dönmez ve cevap süresinden hangi e-postaların kayıtlı olduğu anlaşılamaz.
 */
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword('dummy-password-for-timing-equalization');
  return dummyHash;
}

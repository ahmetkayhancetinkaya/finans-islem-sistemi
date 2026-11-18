import { randomInt } from 'crypto';

/** Karıştırılabilecek harfler (I, L, O, U) çıkarılmış Crockford Base32 alfabesi. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RANDOM_LENGTH = 10;

/**
 * İnsan tarafından okunabilir benzersiz işlem numarası üretir: TRX-20261118-8F3K2Q9ZLM
 *
 * Tarih kısmı müşteri hizmetlerinde işlemi bulmayı kolaylaştırır; rastgele kısım
 * günde 32^10 (~10^15) olasılık verir. Yine de benzersizlik veritabanındaki unique
 * index ile garanti edilir, çakışmada servis yeni numara üretir.
 */
export function generateReferenceNo(now: Date = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  let random = '';
  for (let i = 0; i < RANDOM_LENGTH; i++) random += ALPHABET[randomInt(0, ALPHABET.length)];
  return `TRX-${date}-${random}`;
}

export const REFERENCE_NO_REGEX = /^TRX-\d{8}-[0-9A-HJKMNP-TV-Z]{10}$/;

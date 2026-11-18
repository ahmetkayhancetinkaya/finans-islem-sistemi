import { randomInt } from 'crypto';

/**
 * Türkiye IBAN formatında hesap numarası üretir ve doğrular.
 *
 * Format (26 karakter): TR + 2 kontrol hanesi + 5 banka kodu + 1 rezerv (0) + 16 hesap no
 * Kontrol haneleri ISO 13616 / ISO 7064 mod-97 algoritmasıyla hesaplanır, yani üretilen
 * numaralar gerçek IBAN doğrulayıcılarından geçer.
 *
 * Banka kodu "99999" kurgusaldır; gerçek bir bankaya ait değildir.
 */
export const BANK_CODE = '99999';
const COUNTRY = 'TR';

export function generateIban(bankCode: string = BANK_CODE): string {
  let accountPart = '';
  for (let i = 0; i < 16; i++) accountPart += randomInt(0, 10).toString();

  const bban = `${bankCode}0${accountPart}`;
  return `${COUNTRY}${checkDigits(COUNTRY, bban)}${bban}`;
}

export function isValidIban(iban: string): boolean {
  const normalized = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^TR\d{24}$/.test(normalized)) return false;
  return mod97(toNumeric(normalized.slice(4) + normalized.slice(0, 4))) === 1;
}

function checkDigits(country: string, bban: string): string {
  const remainder = mod97(toNumeric(`${bban}${country}00`));
  return String(98 - remainder).padStart(2, '0');
}

/** Harfleri sayıya çevirir: A=10, B=11, ... Z=35 */
function toNumeric(value: string): string {
  return value.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
}

/** Çok uzun sayısal string'in 97'ye bölümünden kalanı parça parça hesaplar. */
function mod97(numeric: string): number {
  let remainder = 0;
  for (const digit of numeric) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}

import { Prisma } from '@prisma/client';

/**
 * Veritabanındaki Decimal tutarı API cevabında string olarak döner ("1250.50").
 * JSON number kullanılmaz: JavaScript number'ı büyük tutarlarda ve kuruşlarda hassasiyet kaybeder.
 */
export function formatMoney(value: Prisma.Decimal | string | number): string {
  return new Prisma.Decimal(value).toFixed(2);
}

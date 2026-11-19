import { Prisma } from '@prisma/client';

/** Prisma hata kodları: https://www.prisma.io/docs/orm/reference/error-reference */
export const PrismaErrorCode = {
  UniqueViolation: 'P2002',
  RecordNotFound: 'P2025',
} as const;

/**
 * Yük altında oluşabilen, kalıcı olmayan veritabanı hataları: bağlantı havuzu dolu (P2024),
 * transaction süre sınırı (P2028), yazma çakışması/deadlock (P2034) ve doğrudan PostgreSQL
 * kodları (40P01 deadlock, 40001 serialization). İstemci kısa süre sonra tekrar deneyebilir.
 */
const TRANSIENT_PRISMA_CODES = new Set(['P2024', 'P2028', 'P2034']);
const TRANSIENT_PG_CODES = /\b(40P01|40001|55P03)\b/;

export function isTransientDbError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return TRANSIENT_PRISMA_CODES.has(error.code) || TRANSIENT_PG_CODES.test(error.message);
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    return TRANSIENT_PG_CODES.test(error.message);
  }
  return false;
}

export function isPrismaError(
  error: unknown,
  code: (typeof PrismaErrorCode)[keyof typeof PrismaErrorCode],
): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

/** Benzersizlik ihlalinin hangi alan(lar)da olduğunu döner, örn. ['email']. */
export function uniqueViolationTarget(error: Prisma.PrismaClientKnownRequestError): string[] {
  const target = error.meta?.target;
  if (Array.isArray(target)) return target.map(String);
  return typeof target === 'string' ? [target] : [];
}

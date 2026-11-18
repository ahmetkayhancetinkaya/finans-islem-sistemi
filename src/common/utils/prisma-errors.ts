import { Prisma } from '@prisma/client';

/** Prisma hata kodları: https://www.prisma.io/docs/orm/reference/error-reference */
export const PrismaErrorCode = {
  UniqueViolation: 'P2002',
  RecordNotFound: 'P2025',
} as const;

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

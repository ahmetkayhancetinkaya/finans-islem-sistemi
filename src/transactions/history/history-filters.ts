import { Prisma } from '@prisma/client';
import { ValidationException } from '../../common/exceptions/business.exception';
import { parseDateRange, toPrismaDateFilter } from '../../common/utils/date-range';
import {
  TransactionDirection,
  TransactionHistoryQueryDto,
} from './dto/transaction-history-query.dto';

/**
 * Sorgu parametrelerini Prisma filtresine çevirir. Saf fonksiyon: veritabanına dokunmaz,
 * bu yüzden her filtre kombinasyonu ayrı ayrı unit test ile doğrulanabilir.
 *
 * Hesap bazlı geçmiş, ledger yerine transactions tablosundan okunur; çünkü başarısız
 * işlemlerin ledger kaydı yoktur ama kullanıcı onları da geçmişinde görmelidir.
 */
export function buildHistoryWhere(
  accountId: string,
  query: TransactionHistoryQueryDto,
): Prisma.TransactionWhereInput {
  const and: Prisma.TransactionWhereInput[] = [directionFilter(accountId, query.direction)];

  const createdAt = toPrismaDateFilter(parseDateRange(query.startDate, query.endDate));
  if (createdAt) and.push({ createdAt });

  const amount = amountRange(query.minAmount, query.maxAmount);
  if (amount) and.push({ amount });

  if (query.type?.length) and.push({ type: { in: query.type } });
  if (query.status?.length) and.push({ status: { in: query.status } });

  return { AND: and };
}

/** Sıralama alanı eşitse id ile sıralanır: sayfalar arasında kayıt kayması/tekrarı olmaz. */
export function buildHistoryOrderBy(
  query: TransactionHistoryQueryDto,
): Prisma.TransactionOrderByWithRelationInput[] {
  return [{ [query.sortBy]: query.sortOrder }, { id: query.sortOrder }];
}

function directionFilter(
  accountId: string,
  direction?: TransactionDirection,
): Prisma.TransactionWhereInput {
  if (direction === TransactionDirection.IN) return { targetAccountId: accountId };
  if (direction === TransactionDirection.OUT) return { sourceAccountId: accountId };
  return { OR: [{ sourceAccountId: accountId }, { targetAccountId: accountId }] };
}

export function amountRange(min?: string, max?: string): Prisma.DecimalFilter | undefined {
  if (!min && !max) return undefined;

  const filter: Prisma.DecimalFilter = {};
  if (min) filter.gte = new Prisma.Decimal(min);
  if (max) filter.lte = new Prisma.Decimal(max);

  if (min && max && new Prisma.Decimal(min).greaterThan(max)) {
    throw new ValidationException("minAmount, maxAmount'tan büyük olamaz");
  }
  return filter;
}

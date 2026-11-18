import { Prisma } from '@prisma/client';
import { parseDateRange, toPrismaDateFilter } from '../../common/utils/date-range';
import { amountRange } from '../history/history-filters';
import { TransactionListQueryDto } from './transaction-list.dto';

/**
 * Genel işlem listesinin filtresi. Saf fonksiyon (veritabanına dokunmaz).
 * Arama: "TRX" ile başlıyorsa işlem numarasında, "TR" + rakamla başlıyorsa kaynak/hedef
 * IBAN'ında, değilse işlem numarasında arar.
 */
export function buildTransactionListWhere(
  query: TransactionListQueryDto,
): Prisma.TransactionWhereInput {
  const and: Prisma.TransactionWhereInput[] = [];

  const createdAt = toPrismaDateFilter(parseDateRange(query.startDate, query.endDate));
  if (createdAt) and.push({ createdAt });

  const amount = amountRange(query.minAmount, query.maxAmount);
  if (amount) and.push({ amount });

  if (query.type?.length) and.push({ type: { in: query.type } });
  if (query.status?.length) and.push({ status: { in: query.status } });
  if (query.currency) and.push({ currency: query.currency });

  if (query.search) {
    const term = query.search;
    if (/^TR\d/.test(term)) {
      and.push({
        OR: [
          { sourceAccount: { accountNumber: { contains: term } } },
          { targetAccount: { accountNumber: { contains: term } } },
        ],
      });
    } else {
      and.push({ referenceNo: { contains: term, mode: 'insensitive' } });
    }
  }

  return { AND: and };
}

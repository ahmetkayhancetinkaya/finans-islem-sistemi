import { Injectable } from '@nestjs/common';
import {
  buildKeysetPage,
  decodeCursor,
  KeysetPage,
  keysetCondition,
} from '../../common/dto/keyset-pagination';
import { toSkipTake } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { Traced } from '../../tracing/traced.decorator';
import { ACCOUNT_PARTY_SELECT } from '../dto/account-party.dto';
import { buildTransactionListWhere } from './transaction-list-filters';
import { TransactionListItemDto, TransactionListQueryDto } from './transaction-list.dto';

@Traced()
@Injectable()
export class TransactionListService {
  constructor(private readonly prisma: PrismaService) {}

  /** Tüm işlemler (çalışan). Sayfa numarası veya imleçle (cursor) sayfalanır. */
  async find(query: TransactionListQueryDto): Promise<KeysetPage<TransactionListItemDto>> {
    const filters = buildTransactionListWhere(query);
    const sort = { field: query.sortBy, order: query.sortOrder };
    const cursor = query.cursor
      ? decodeCursor(query.cursor, sort.field === 'amount' ? 'decimal' : 'date')
      : undefined;
    const where = cursor ? { AND: [filters, keysetCondition(sort, cursor)] } : filters;

    const findPage = this.prisma.transaction.findMany({
      where,
      orderBy: [{ [sort.field]: sort.order }, { id: sort.order }],
      ...(cursor ? {} : { skip: toSkipTake(query).skip }),
      take: query.limit + 1,
      include: {
        sourceAccount: { select: ACCOUNT_PARTY_SELECT },
        targetAccount: { select: ACCOUNT_PARTY_SELECT },
      },
    });

    // İmleçle istenince COUNT(*) çalışmaz (milyonlarca satırda en pahalı sorgu)
    const [rows, total] = cursor
      ? [await findPage, null]
      : await this.prisma.$transaction([findPage, this.prisma.transaction.count({ where })]);

    return buildKeysetPage(
      rows,
      query,
      total,
      (tx) => (sort.field === 'amount' ? tx.amount.toFixed(4) : tx.createdAt),
      TransactionListItemDto.from,
    );
  }
}

import { Injectable } from '@nestjs/common';
import { Traced } from '../../tracing/traced.decorator';
import { buildPage, Paginated, toSkipTake } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT_PARTY_SELECT } from '../dto/account-party.dto';
import { buildTransactionListWhere } from './transaction-list-filters';
import { TransactionListItemDto, TransactionListQueryDto } from './transaction-list.dto';

@Traced()
@Injectable()
export class TransactionListService {
  constructor(private readonly prisma: PrismaService) {}

  async find(query: TransactionListQueryDto): Promise<Paginated<TransactionListItemDto>> {
    const where = buildTransactionListWhere(query);

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        orderBy: [{ [query.sortBy]: query.sortOrder }, { id: query.sortOrder }],
        ...toSkipTake(query),
        include: {
          sourceAccount: { select: ACCOUNT_PARTY_SELECT },
          targetAccount: { select: ACCOUNT_PARTY_SELECT },
        },
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return buildPage(rows.map(TransactionListItemDto.from), total, query);
  }
}

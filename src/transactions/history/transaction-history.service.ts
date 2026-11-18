import { Injectable } from '@nestjs/common';
import { Traced } from '../../tracing/traced.decorator';
import { AccountsService } from '../../accounts/accounts.service';
import { buildPage, Paginated, toSkipTake } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT_PARTY_SELECT } from '../dto/account-party.dto';
import { AccountTransactionDto } from './dto/account-transaction.dto';
import { TransactionHistoryQueryDto } from './dto/transaction-history-query.dto';
import { buildHistoryOrderBy, buildHistoryWhere } from './history-filters';

@Traced()
@Injectable()
export class TransactionHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountsService,
  ) {}

  async findByAccount(
    accountId: string,
    query: TransactionHistoryQueryDto,
  ): Promise<Paginated<AccountTransactionDto>> {
    // Olmayan hesap için boş liste yerine 404: istemci yanlış id'yi fark edebilsin.
    await this.accountsService.getOrThrow(accountId);

    const where = buildHistoryWhere(accountId, query);

    const [transactions, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        orderBy: buildHistoryOrderBy(query),
        ...toSkipTake(query),
        // Sadece bu hesaba ait ledger satırı: "işlem sonrası bakiye" için.
        include: {
          ledgerEntries: { where: { accountId } },
          sourceAccount: { select: ACCOUNT_PARTY_SELECT },
          targetAccount: { select: ACCOUNT_PARTY_SELECT },
        },
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return buildPage(
      transactions.map((tx) => AccountTransactionDto.from(tx, accountId)),
      total,
      query,
    );
  }
}

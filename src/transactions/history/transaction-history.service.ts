import { Injectable } from '@nestjs/common';
import { AccountsService } from '../../accounts/accounts.service';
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

  /**
   * Hesabın işlem geçmişi. Sayfa numarasıyla (page) veya imleçle (cursor) sayfalanır;
   * imleçle istenince OFFSET ve COUNT(*) kullanılmaz (bkz. keyset-pagination.ts).
   */
  async findByAccount(
    accountId: string,
    query: TransactionHistoryQueryDto,
  ): Promise<KeysetPage<AccountTransactionDto>> {
    // Olmayan hesap için boş liste yerine 404: istemci yanlış id'yi fark edebilsin.
    await this.accountsService.getOrThrow(accountId);

    const filters = buildHistoryWhere(accountId, query);
    const sort = { field: query.sortBy, order: query.sortOrder };
    const cursor = query.cursor
      ? decodeCursor(query.cursor, sort.field === 'amount' ? 'decimal' : 'date')
      : undefined;
    const where = cursor ? { AND: [filters, keysetCondition(sort, cursor)] } : filters;

    const findPage = this.prisma.transaction.findMany({
      where,
      orderBy: buildHistoryOrderBy(query),
      // limit + 1 satır: fazladan satır varsa bir sonraki sayfa vardır
      ...(cursor ? {} : { skip: toSkipTake(query).skip }),
      take: query.limit + 1,
      // Sadece bu hesaba ait ledger satırı: "işlem sonrası bakiye" için.
      include: {
        ledgerEntries: { where: { accountId } },
        sourceAccount: { select: ACCOUNT_PARTY_SELECT },
        targetAccount: { select: ACCOUNT_PARTY_SELECT },
      },
    });

    // İmleçle istenince COUNT(*) çalışmaz: büyük hesaplarda en pahalı sorgu budur
    const [rows, total] = cursor
      ? [await findPage, null]
      : await this.prisma.$transaction([findPage, this.prisma.transaction.count({ where })]);

    return buildKeysetPage(
      rows,
      query,
      total,
      (tx) => (sort.field === 'amount' ? tx.amount.toFixed(4) : tx.createdAt),
      (tx) => AccountTransactionDto.from(tx, accountId),
    );
  }
}

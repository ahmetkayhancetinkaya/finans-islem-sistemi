import { Injectable } from '@nestjs/common';
import { EntryDirection, Prisma, TransactionStatus } from '@prisma/client';
import { ResourceNotFoundException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/exceptions/error-codes';
import { Traced } from '../../tracing/traced.decorator';
import { MoneyCommand } from '../domain/money-command';
import {
  assertAccountActive,
  assertSameCurrency,
  assertSufficientBalance,
  LockedAccount,
} from '../domain/transaction-rules';
import { TransactionWithEntries } from '../dto/transaction-response.dto';

/**
 * Para hareketinin atomik kısmı. Sadece çağıranın açtığı veritabanı transaction'ı içinde
 * çalışır (tx parametresi): hesapları kilitler, kuralları uygular, bakiyeleri ve ledger'ı yazar.
 * Tekil işlemler ve toplu transfer aynı kilitleme ve kayıt kurallarını buradan kullanır.
 */
@Traced()
@Injectable()
export class MoneyMovementService {
  /**
   * Hesap satırları SELECT ... FOR NO KEY UPDATE ile kilitlenir: aynı hesaba eşzamanlı gelen diğer
   * işlemler bu transaction bitene kadar bekler. Böylece iki eşzamanlı çekim aynı bakiyeyi
   * görüp hesabı eksiye düşüremez.
   */
  async apply(
    tx: Prisma.TransactionClient,
    transactionId: string,
    cmd: MoneyCommand,
  ): Promise<TransactionWithEntries> {
    const locked = await this.lockAccounts(tx, [cmd.sourceAccountId, cmd.targetAccountId]);
    const source = cmd.sourceAccountId ? locked.get(cmd.sourceAccountId) : undefined;
    const target = cmd.targetAccountId ? locked.get(cmd.targetAccountId) : undefined;

    if (source) assertAccountActive(source, 'source');
    if (target) assertAccountActive(target, 'target');
    if (source && target) assertSameCurrency(source, target);
    if (source) assertSufficientBalance(source, cmd.amount);

    const entries: Prisma.LedgerEntryCreateManyInput[] = [];
    if (source) {
      entries.push(await this.post(tx, transactionId, source, EntryDirection.DEBIT, cmd.amount));
    }
    if (target) {
      entries.push(await this.post(tx, transactionId, target, EntryDirection.CREDIT, cmd.amount));
    }
    await tx.ledgerEntry.createMany({ data: entries });

    return tx.transaction.update({
      where: { id: transactionId },
      data: { status: TransactionStatus.SUCCESS, completedAt: new Date() },
      include: { ledgerEntries: true },
    });
  }

  /**
   * Hesapları tek sorguda ve her zaman aynı sırada (id'ye göre) kilitler. PostgreSQL satır
   * kilitlerini ORDER BY sırasıyla alır: A->B ve B->A transferleri aynı anda gelse bile ikisi de
   * önce aynı hesabı kilitlemeye çalışır. Toplu transferde 100 alıcı da olsa tek gidiş-dönüştür.
   *
   * Neden FOR UPDATE değil FOR NO KEY UPDATE? Hesaba referans veren her INSERT (işlem kaydı,
   * ledger satırı) yabancı anahtar kontrolü için hesap satırına FOR KEY SHARE kilidi alır ve bunu
   * kolon sırasıyla (önce kaynak, sonra hedef) yapar. FOR UPDATE bu kilitle çakışır: A->B işlem
   * kaydı ile B->A para hareketi birbirini bekleyip deadlock'a girer (yük testinde yakalandı).
   * FOR NO KEY UPDATE, anahtar olmayan kolonları (bakiye) güncellemek için tasarlanmıştır ve
   * yabancı anahtar kontrollerini bloklamaz; iki para hareketi ise yine birbirini bekler, yani
   * eşzamanlı çekimlerin bakiyeyi eksiye düşürememesi garantisi aynen sürer.
   */
  async lockAccounts(
    tx: Prisma.TransactionClient,
    ids: (string | null)[],
  ): Promise<Map<string, LockedAccount>> {
    const sorted = [...new Set(ids.filter((id): id is string => !!id))].sort();
    const rows = await tx.$queryRaw<LockedAccount[]>`
      SELECT id, balance, status::text AS status, currency::text AS currency
      FROM accounts
      WHERE id = ANY(${sorted}::uuid[])
      ORDER BY id
      FOR NO KEY UPDATE`;
    if (rows.length !== sorted.length) {
      throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı');
    }
    return new Map(
      rows.map((row) => [row.id, { ...row, balance: new Prisma.Decimal(row.balance) }]),
    );
  }

  /**
   * Kilitli hesabın bakiyesini günceller ve yazılacak ledger satırını döner. Bellekteki kilitli
   * kopya da güncellenir: aynı transaction içinde aynı hesaba ikinci hareket (toplu transfer)
   * güncel bakiyeyi görür.
   */
  async post(
    tx: Prisma.TransactionClient,
    transactionId: string,
    account: LockedAccount,
    direction: EntryDirection,
    amount: Prisma.Decimal,
  ): Promise<Prisma.LedgerEntryCreateManyInput> {
    const balanceAfter =
      direction === EntryDirection.DEBIT
        ? account.balance.minus(amount)
        : account.balance.plus(amount);
    await tx.account.update({
      where: { id: account.id },
      data: { balance: balanceAfter, version: { increment: 1 } },
    });
    account.balance = balanceAfter;
    return { transactionId, accountId: account.id, direction, amount, balanceAfter };
  }
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Currency, TransactionStatus, TransactionType } from '@prisma/client';
import { KeysetPageMetaDto } from '../../../common/dto/keyset-pagination';
import { formatMoney } from '../../../common/utils/money';
import { AccountPartyRow } from '../../dto/account-party.dto';
import { TransactionWithEntries } from '../../dto/transaction-response.dto';

export type HistoryTransaction = TransactionWithEntries & {
  sourceAccount?: AccountPartyRow | null;
  targetAccount?: AccountPartyRow | null;
};
import { TransactionDirection } from './transaction-history-query.dto';

/** Bir işlemin, sorgulanan hesabın bakış açısından görünümü (hesap ekstresi satırı). */
export class AccountTransactionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'TRX-20261118-8F3K2Q9ZLM' })
  referenceNo: string;

  @ApiProperty({ enum: TransactionType })
  type: TransactionType;

  @ApiProperty({ enum: TransactionStatus })
  status: TransactionStatus;

  @ApiProperty({ enum: TransactionDirection, description: 'Bu hesap için giriş mi çıkış mı' })
  direction: TransactionDirection;

  @ApiProperty({ example: '150.75' })
  amount: string;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Transferde karşı hesap; yükleme/çekmede boş',
  })
  counterpartyAccountId: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'TR129999900000000000000123',
    description: "Transferde karşı hesabın IBAN'ı",
  })
  counterpartyAccountNumber: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Mehmet Kaya',
    description: 'Transferde karşı hesabın sahibi',
  })
  counterpartyName: string | null;

  @ApiProperty({
    description:
      'Karşı hesap, sorgulanan hesabın sahibine mi ait (kendi hesapları arası transfer). ' +
      'Arayüzde "Mehmet Kaya (Siz)" olarak gösterilir.',
  })
  counterpartyIsOwn: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Birikim',
    description: 'Karşı hesabın adı: sadece kendi hesapları arası transferde dolu',
  })
  counterpartyAccountName: string | null;

  @ApiPropertyOptional({
    type: String,
    example: '1099.75',
    nullable: true,
    description: 'İşlem sonrası bu hesabın bakiyesi (sadece başarılı işlemlerde)',
  })
  balanceAfter: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'INSUFFICIENT_BALANCE' })
  failureCode: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  failureReason: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  completedAt: Date | null;

  static from(tx: HistoryTransaction, accountId: string): AccountTransactionDto {
    const isOutgoing = tx.sourceAccountId === accountId;
    const entry = tx.ledgerEntries?.find((e) => e.accountId === accountId);
    const counterparty = isOutgoing ? tx.targetAccount : tx.sourceAccount;
    const self = isOutgoing ? tx.sourceAccount : tx.targetAccount;
    const isOwn = !!counterparty && !!self && counterparty.customerId === self.customerId;

    return {
      id: tx.id,
      referenceNo: tx.referenceNo,
      type: tx.type,
      status: tx.status,
      direction: isOutgoing ? TransactionDirection.OUT : TransactionDirection.IN,
      amount: formatMoney(tx.amount),
      currency: tx.currency,
      counterpartyAccountId: isOutgoing ? tx.targetAccountId : tx.sourceAccountId,
      counterpartyAccountNumber: counterparty?.accountNumber ?? null,
      counterpartyName: counterparty
        ? `${counterparty.customer.firstName} ${counterparty.customer.lastName}`
        : null,
      counterpartyIsOwn: isOwn,
      counterpartyAccountName: isOwn ? counterparty.name : null,
      balanceAfter: entry ? formatMoney(entry.balanceAfter) : null,
      description: tx.description,
      failureCode: tx.failureCode,
      failureReason: tx.failureReason,
      createdAt: tx.createdAt,
      completedAt: tx.completedAt,
    };
  }
}

export class AccountTransactionListDto {
  @ApiProperty({ type: [AccountTransactionDto] })
  data: AccountTransactionDto[];

  @ApiProperty({ type: KeysetPageMetaDto })
  meta: KeysetPageMetaDto;
}

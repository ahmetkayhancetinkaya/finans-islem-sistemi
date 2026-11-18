import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';

/** İşlem listelerinde kaynak/hedef hesabın gösterim bilgisi için Prisma select'i. */
export const ACCOUNT_PARTY_SELECT = {
  accountNumber: true,
  name: true,
  customerId: true,
  customer: { select: { firstName: true, lastName: true } },
} satisfies Prisma.AccountSelect;

export type AccountPartyRow = Prisma.AccountGetPayload<{ select: typeof ACCOUNT_PARTY_SELECT }>;

/** İşlemin bir tarafı (kaynak veya hedef hesap): ekranda IBAN ve hesap sahibi gösterilir. */
export class AccountPartyDto {
  @ApiProperty({ format: 'uuid' })
  accountId: string;

  @ApiProperty({ example: 'TR129999900000000000000123' })
  accountNumber: string;

  @ApiProperty({ example: 'Ayşe Yılmaz' })
  ownerName: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Birikim' })
  accountName: string | null;

  static from(accountId: string | null, row?: AccountPartyRow | null): AccountPartyDto | null {
    if (!accountId || !row) return null;
    return {
      accountId,
      accountNumber: row.accountNumber,
      ownerName: `${row.customer.firstName} ${row.customer.lastName}`,
      accountName: row.name,
    };
  }
}

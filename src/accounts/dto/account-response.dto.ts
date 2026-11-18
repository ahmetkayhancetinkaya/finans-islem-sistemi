import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Account, AccountStatus, Currency } from '@prisma/client';
import { formatMoney } from '../../common/utils/money';

export class AccountResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'TR129999900000000000000123' })
  accountNumber: string;

  @ApiProperty({ format: 'uuid' })
  customerId: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Birikim' })
  name: string | null;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  /** Hassasiyet kaybı olmaması için string olarak döner. */
  @ApiProperty({ example: '1250.50' })
  balance: string;

  @ApiProperty({ enum: AccountStatus })
  status: AccountStatus;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  static from(entity: Account): AccountResponseDto {
    return {
      id: entity.id,
      accountNumber: entity.accountNumber,
      customerId: entity.customerId,
      name: entity.name,
      currency: entity.currency,
      balance: formatMoney(entity.balance),
      status: entity.status,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}

export class BalanceResponseDto {
  @ApiProperty({ format: 'uuid' })
  accountId: string;

  @ApiProperty({ example: 'TR129999900000000000000123' })
  accountNumber: string;

  @ApiProperty({ example: '1250.50' })
  balance: string;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiProperty({ enum: AccountStatus })
  status: AccountStatus;

  /** Bakiyenin okunduğu an. */
  @ApiProperty()
  asOf: Date;
}

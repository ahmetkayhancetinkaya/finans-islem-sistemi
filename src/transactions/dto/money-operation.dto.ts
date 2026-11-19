import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isValidIban } from '../../common/utils/iban';
import { IsMoneyAmount } from '../../common/validators/is-money-amount';

@ValidatorConstraint({ name: 'isIban' })
export class IsIbanConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidIban(value);
  }

  defaultMessage(): string {
    return 'targetAccountNumber geçerli bir TR IBAN olmalı';
  }
}

export const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

abstract class AmountAndDescription {
  @ApiProperty({
    type: String,
    example: '150.75',
    description: "0'dan büyük, en fazla 2 ondalık hane. Hassasiyet için string önerilir.",
  })
  @IsMoneyAmount()
  amount: string;

  @ApiPropertyOptional({ example: 'Kira ödemesi', maxLength: 255 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class DepositDto extends AmountAndDescription {
  @ApiProperty({ format: 'uuid', description: 'Para yüklenecek hesap' })
  @IsUUID()
  accountId: string;
}

export class WithdrawDto extends AmountAndDescription {
  @ApiProperty({ format: 'uuid', description: 'Para çekilecek hesap' })
  @IsUUID()
  accountId: string;
}

export class TransferDto extends AmountAndDescription {
  @ApiProperty({ format: 'uuid', description: 'Paranın çıkacağı hesap' })
  @IsUUID()
  sourceAccountId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Paranın gireceği hesap (ID). targetAccountNumber ile birlikte verilmez.',
  })
  @ValidateIf((o: TransferDto) => !o.targetAccountNumber)
  @IsUUID()
  targetAccountId?: string;

  @ApiPropertyOptional({
    example: 'TR330006100519786457841326',
    description:
      "Paranın gireceği hesabın IBAN'ı (boşluklu da yazılabilir). targetAccountId yerine.",
  })
  @ValidateIf((o: TransferDto) => !o.targetAccountId)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value,
  )
  @IsString()
  @Validate(IsIbanConstraint)
  targetAccountNumber?: string;
}

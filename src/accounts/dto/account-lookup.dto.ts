import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountStatus, Currency } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsString,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isValidIban } from '../../common/utils/iban';

@ValidatorConstraint({ name: 'isIban' })
class IsIbanConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidIban(value);
  }

  defaultMessage(): string {
    return 'accountNumber geçerli bir TR IBAN olmalı';
  }
}

export class AccountLookupQueryDto {
  @ApiProperty({ example: 'TR33 0006 1005 1978 6457 8413 26', description: 'Boşluklu yazılabilir' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value,
  )
  @IsString()
  @Validate(IsIbanConstraint)
  accountNumber: string;
}

/**
 * IBAN ile hesap sorgulama sonucu. Çalışan tüm bilgileri görür; müşteri sadece transfer
 * öncesi doğrulama için para birimini ve maskelenmiş hesap sahibi adını görür
 * (bankacılık uygulamalarındaki "Me**** Ka**" gösterimi). Hesap müşterinin kendisine aitse
 * adı maskelenmez, `isOwn: true` ve hesap adı da döner (arayüzde "Mehmet Kaya (Siz) · Birikim").
 */
export class AccountLookupDto {
  @ApiProperty({ example: 'TR129999900000000000000123' })
  accountNumber: string;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiProperty({
    example: 'Me**** Ka**',
    description: 'Müşterilere maskelenmiş döner (hesap kendisininse tam ad)',
  })
  ownerName: string;

  @ApiProperty({ description: 'Hesap, sorgulayan müşterinin kendisine mi ait' })
  isOwn: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Hesap adı: sadece hesap sahibine ve çalışanlara',
  })
  accountName?: string | null;

  @ApiPropertyOptional({ format: 'uuid', description: 'Sadece çalışanlara' })
  accountId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Sadece çalışanlara' })
  customerId?: string;

  @ApiPropertyOptional({ enum: AccountStatus, description: 'Sadece çalışanlara' })
  status?: AccountStatus;
}

/** "Mehmet Kaya" -> "Me**** Ka**": her kelimenin ilk iki harfi görünür. */
export function maskName(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const chars = [...word];
      return chars.slice(0, 2).join('') + '*'.repeat(Math.max(chars.length - 2, 1));
    })
    .join(' ');
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Currency } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

/** Hesap adı: baştaki/sondaki boşluklar kırpılır, boş metin "isim yok" (null) sayılır. */
export const normalizeAccountName = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed === '' ? null : trimmed;
};

export const ACCOUNT_NAME_MAX = 40;

export class CreateAccountDto {
  @ApiPropertyOptional({ enum: Currency, default: Currency.TRY })
  @IsOptional()
  @IsEnum(Currency)
  currency: Currency = Currency.TRY;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: ACCOUNT_NAME_MAX,
    example: 'Birikim',
    description: 'Hesaba verilen ad (isteğe bağlı). Sadece hesap sahibine ve çalışanlara görünür.',
  })
  @Transform(normalizeAccountName)
  @IsOptional()
  @IsString()
  @MaxLength(ACCOUNT_NAME_MAX)
  name?: string | null;
}

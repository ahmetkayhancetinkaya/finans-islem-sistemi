import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, ValidateIf } from 'class-validator';
import { ACCOUNT_NAME_MAX, normalizeAccountName } from './create-account.dto';

/** Hesap adını değiştirme. `null` veya boş metin adı kaldırır. */
export class UpdateAccountDto {
  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: ACCOUNT_NAME_MAX,
    example: 'Tatil birikimi',
    description: 'Yeni hesap adı; null veya boş metin adı kaldırır',
  })
  @Transform(normalizeAccountName)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(ACCOUNT_NAME_MAX)
  name: string | null;
}

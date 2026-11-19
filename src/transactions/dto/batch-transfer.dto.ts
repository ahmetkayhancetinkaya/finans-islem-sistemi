import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Currency } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IsMoneyAmount } from '../../common/validators/is-money-amount';
import { IsIbanConstraint, trim } from './money-operation.dto';
import { TransactionResponseDto } from './transaction-response.dto';

export const MAX_BATCH_ITEMS = 100;

export class BatchTransferItemDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Alıcı hesap (ID) veya targetAccountNumber' })
  @ValidateIf((o: BatchTransferItemDto) => !o.targetAccountNumber)
  @IsUUID()
  targetAccountId?: string;

  @ApiPropertyOptional({ example: 'TR330006100519786457841326', description: "Alıcının IBAN'ı" })
  @ValidateIf((o: BatchTransferItemDto) => !o.targetAccountId)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value,
  )
  @IsString()
  @Validate(IsIbanConstraint)
  targetAccountNumber?: string;

  @ApiProperty({ type: String, example: '15000.00' })
  @IsMoneyAmount()
  amount: string;

  @ApiPropertyOptional({ example: 'Kasım maaşı', maxLength: 255 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  description?: string;
}

/** Tek hesaptan birden çok alıcıya, ya hep ya hiç (ör. maaş ödemesi). */
export class BatchTransferDto {
  @ApiProperty({ format: 'uuid', description: 'Paranın çıkacağı hesap' })
  @IsUUID()
  sourceAccountId: string;

  @ApiProperty({ type: [BatchTransferItemDto], minItems: 1, maxItems: MAX_BATCH_ITEMS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BATCH_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => BatchTransferItemDto)
  items: BatchTransferItemDto[];
}

export class BatchTransferResultDto {
  @ApiProperty({ format: 'uuid' })
  sourceAccountId: string;

  @ApiProperty({ enum: Currency })
  currency: Currency;

  @ApiProperty({ example: 3 })
  count: number;

  @ApiProperty({ example: '45000.00' })
  totalAmount: string;

  @ApiProperty({ example: '12500.00', description: 'Toplu transfer sonrası kaynak hesap bakiyesi' })
  sourceBalanceAfter: string;

  @ApiProperty({ type: [TransactionResponseDto] })
  transactions: TransactionResponseDto[];
}

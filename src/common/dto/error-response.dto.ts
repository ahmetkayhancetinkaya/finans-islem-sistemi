import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Swagger dokümantasyonu için standart hata cevabının şeması. */
export class ErrorResponseDto {
  @ApiProperty({ example: 404 })
  statusCode: number;

  @ApiProperty({ example: 'ACCOUNT_NOT_FOUND' })
  code: string;

  @ApiProperty({ example: 'Hesap bulunamadı' })
  message: string;

  @ApiPropertyOptional({ example: ['email must be an email'] })
  details?: unknown;

  @ApiProperty({ example: '/api/v1/accounts/0b6f...' })
  path: string;

  @ApiProperty({ example: '2026-11-18T12:00:00.000Z' })
  timestamp: string;
}

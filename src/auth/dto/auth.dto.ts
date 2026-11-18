import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { CreateCustomerDto } from '../../customers/dto/create-customer.dto';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** En az 8, en fazla 128 karakter; en az bir harf ve bir rakam. */
export const PASSWORD_RULE = /^(?=.*\p{L})(?=.*\d).{8,128}$/u;

export class LoginDto {
  @ApiProperty({ example: 'ayse.yilmaz@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'Guvenli123', format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;

  /**
   * Giriş ekranında seçilen taraf (müşteri / banka çalışanı). Verilirse, hesabın rolü bununla
   * eşleşmezse giriş reddedilir; böylece kullanıcı yanlış sekmeden girdiğini açıkça görür.
   */
  @ApiPropertyOptional({ enum: UserRole, description: 'Giriş ekranında seçilen taraf' })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

/** Müşterinin kendi kendine kaydı: müşteri bilgileri + şifre. */
export class RegisterDto extends CreateCustomerDto {
  @ApiProperty({
    example: 'Guvenli123',
    format: 'password',
    description: '8-128 karakter, en az bir harf ve bir rakam',
  })
  @IsString()
  @Matches(PASSWORD_RULE, {
    message: 'password 8-128 karakter olmalı ve en az bir harf ile bir rakam içermeli',
  })
  password: string;
}

/** Banka çalışanının davet koduyla kaydı. */
export class RegisterEmployeeDto {
  @ApiProperty({ example: 'ahmet.calisan@banka.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({
    example: 'Guvenli123',
    format: 'password',
    description: '8-128 karakter, harf ve rakam',
  })
  @IsString()
  @Matches(PASSWORD_RULE, {
    message: 'password 8-128 karakter olmalı ve en az bir harf ile bir rakam içermeli',
  })
  password: string;

  @ApiProperty({ description: 'Bankanın verdiği çalışan davet kodu' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  inviteCode: string;
}

/** Çalışanın müşteriye tanımladığı ilk şifre. */
export class CreateCustomerLoginDto {
  @ApiProperty({
    example: 'Gecici123',
    format: 'password',
    description: '8-128 karakter, harf ve rakam',
  })
  @IsString()
  @Matches(PASSWORD_RULE, {
    message: 'password 8-128 karakter olmalı ve en az bir harf ile bir rakam içermeli',
  })
  password: string;
}

export class MeCustomerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Ayşe' })
  firstName: string;

  @ApiProperty({ example: 'Yılmaz' })
  lastName: string;
}

export class MeResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'ayse.yilmaz@example.com' })
  email: string;

  @ApiProperty({ enum: UserRole })
  role: UserRole;

  @ApiPropertyOptional({ type: MeCustomerDto, nullable: true, description: 'Çalışanlarda boş' })
  customer: MeCustomerDto | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastLoginAt: Date | null;
}

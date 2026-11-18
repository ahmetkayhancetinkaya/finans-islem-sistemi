import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Customer } from '@prisma/client';
import { PageMetaDto } from '../../common/dto/pagination.dto';

export class CustomerResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Ayşe' })
  firstName: string;

  @ApiProperty({ example: 'Yılmaz' })
  lastName: string;

  @ApiProperty({ example: 'ayse.yilmaz@example.com' })
  email: string;

  @ApiPropertyOptional({ type: String, example: '+905551112233', nullable: true })
  phone: string | null;

  @ApiProperty({ description: 'İnternet bankacılığı giriş bilgisi tanımlı mı' })
  hasLogin: boolean;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  static from(entity: Customer & { user?: { id: string } | null }): CustomerResponseDto {
    return {
      id: entity.id,
      firstName: entity.firstName,
      lastName: entity.lastName,
      email: entity.email,
      phone: entity.phone,
      hasLogin: !!entity.user,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}

export class CustomerListResponseDto {
  @ApiProperty({ type: [CustomerResponseDto] })
  data: CustomerResponseDto[];

  @ApiProperty({ type: PageMetaDto })
  meta: PageMetaDto;
}

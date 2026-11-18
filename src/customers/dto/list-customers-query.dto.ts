import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

export class ListCustomersQueryDto extends PaginationQueryDto {
  /** Ad, soyad veya e-postada büyük/küçük harf duyarsız arama. */
  @ApiPropertyOptional({ example: 'ayşe' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

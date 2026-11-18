import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AccessPolicy } from '../auth/access-policy.service';
import { ApiSessionAuth } from '../auth/api-auth.decorator';
import { CurrentUser, Roles } from '../auth/decorators';
import { SessionUser } from '../auth/session-user';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { Paginated } from '../common/dto/pagination.dto';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { CustomerListResponseDto, CustomerResponseDto } from './dto/customer-response.dto';
import { ListCustomersQueryDto } from './dto/list-customers-query.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

@ApiTags('Customers')
@ApiSessionAuth()
@ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Validasyon hatası' })
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly access: AccessPolicy,
  ) {}

  @Post()
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Müşteri oluştur (çalışan)' })
  @ApiCreatedResponse({ type: CustomerResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'E-posta zaten kayıtlı' })
  create(@Body() dto: CreateCustomerDto): Promise<CustomerResponseDto> {
    return this.customersService.create(dto);
  }

  @Get()
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Müşterileri listele (çalışan)' })
  @ApiOkResponse({ type: CustomerListResponseDto })
  findAll(@Query() query: ListCustomersQueryDto): Promise<Paginated<CustomerResponseDto>> {
    return this.customersService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Müşteri detayı (çalışan veya müşterinin kendisi)' })
  @ApiOkResponse({ type: CustomerResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SessionUser,
  ): Promise<CustomerResponseDto> {
    this.access.assertCustomerAccess(user, id);
    return this.customersService.findOne(id);
  }

  @Patch(':id')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({
    summary: 'Müşteri bilgilerini güncelle (çalışan)',
    description: 'E-posta değişirse müşterinin giriş e-postası da birlikte güncellenir.',
  })
  @ApiOkResponse({ type: CustomerResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'E-posta zaten kayıtlı' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ): Promise<CustomerResponseDto> {
    return this.customersService.update(id, dto);
  }
}

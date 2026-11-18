import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AccessPolicy } from '../auth/access-policy.service';
import { ApiSessionAuth } from '../auth/api-auth.decorator';
import { CurrentUser, Roles } from '../auth/decorators';
import { SessionUser } from '../auth/session-user';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AccountsService } from './accounts.service';
import { AccountResponseDto, BalanceResponseDto } from './dto/account-response.dto';
import { AccountLookupDto, AccountLookupQueryDto } from './dto/account-lookup.dto';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { UpdateAccountStatusDto } from './dto/update-account-status.dto';

@ApiTags('Accounts')
@ApiSessionAuth()
@ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Validasyon hatası' })
@ApiNotFoundResponse({ type: ErrorResponseDto })
@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly access: AccessPolicy,
  ) {}

  /** ':id' rotasından önce tanımlanmalı: aksi halde "lookup" bir ID gibi yorumlanır. */
  @Get('lookup')
  @ApiOperation({
    summary: 'IBAN ile hesap sorgula',
    description:
      'Çalışan hesabın tüm bilgilerini görür. Müşteri, transfer öncesi alıcıyı doğrulamak için ' +
      'sadece para birimini ve maskelenmiş hesap sahibi adını görür.',
  })
  @ApiOkResponse({ type: AccountLookupDto })
  lookup(
    @Query() query: AccountLookupQueryDto,
    @CurrentUser() user: SessionUser,
  ): Promise<AccountLookupDto> {
    return this.accountsService.lookupByNumber(
      query.accountNumber,
      this.access.isEmployee(user),
      user.customerId,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Hesap detayı (çalışan veya hesap sahibi)' })
  @ApiOkResponse({ type: AccountResponseDto })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SessionUser,
  ): Promise<AccountResponseDto> {
    await this.access.assertAccountAccess(user, id);
    return this.accountsService.findOne(id);
  }

  @Get(':id/balance')
  @ApiOperation({ summary: 'Güncel bakiye (çalışan veya hesap sahibi)' })
  @ApiOkResponse({ type: BalanceResponseDto })
  async getBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SessionUser,
  ): Promise<BalanceResponseDto> {
    await this.access.assertAccountAccess(user, id);
    return this.accountsService.getBalance(id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Hesap adını değiştir (çalışan veya hesap sahibi)',
    description: 'null veya boş metin adı kaldırır.',
  })
  @ApiOkResponse({ type: AccountResponseDto })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountDto,
    @CurrentUser() user: SessionUser,
  ): Promise<AccountResponseDto> {
    await this.access.assertAccountAccess(user, id);
    return this.accountsService.updateName(id, dto);
  }

  @Patch(':id/status')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({ summary: 'Hesabı aktif/pasif yap (çalışan)' })
  @ApiOkResponse({ type: AccountResponseDto })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountStatusDto,
  ): Promise<AccountResponseDto> {
    return this.accountsService.updateStatus(id, dto);
  }
}

/** Müşteriye bağlı hesap işlemleri: /customers/:customerId/accounts */
@ApiTags('Accounts')
@ApiSessionAuth()
@ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Validasyon hatası' })
@ApiNotFoundResponse({ type: ErrorResponseDto, description: 'Müşteri bulunamadı' })
@ApiParam({ name: 'customerId', format: 'uuid' })
@Controller('customers/:customerId/accounts')
export class CustomerAccountsController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly access: AccessPolicy,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Yeni hesap aç (çalışan veya müşterinin kendisi)' })
  @ApiCreatedResponse({ type: AccountResponseDto })
  create(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: CreateAccountDto,
    @CurrentUser() user: SessionUser,
  ): Promise<AccountResponseDto> {
    this.access.assertCustomerAccess(user, customerId);
    return this.accountsService.create(customerId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Müşterinin hesapları (çalışan veya müşterinin kendisi)' })
  @ApiOkResponse({ type: [AccountResponseDto] })
  findAll(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @CurrentUser() user: SessionUser,
  ): Promise<AccountResponseDto[]> {
    this.access.assertCustomerAccess(user, customerId);
    return this.accountsService.findByCustomer(customerId);
  }
}

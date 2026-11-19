import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Response } from 'express';
import { UserRole } from '@prisma/client';
import { AccessPolicy } from '../auth/access-policy.service';
import { ApiSessionAuth } from '../auth/api-auth.decorator';
import { CurrentUser, Roles } from '../auth/decorators';
import { SessionUser } from '../auth/session-user';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { KeysetPage } from '../common/dto/keyset-pagination';
import {
  TransactionListDto,
  TransactionListItemDto,
  TransactionListQueryDto,
} from './list/transaction-list.dto';
import { TransactionListService } from './list/transaction-list.service';
import { BatchTransferService } from './batch/batch-transfer.service';
import { BatchTransferDto, BatchTransferResultDto } from './dto/batch-transfer.dto';
import { DepositDto, TransferDto, WithdrawDto } from './dto/money-operation.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { IDEMPOTENCY_HEADER, IdempotencyKey } from './idempotency-key.decorator';
import { ExecutionResult, TransactionsService } from './transactions.service';

const IdempotencyHeaderDoc = ApiHeader({
  name: IDEMPOTENCY_HEADER,
  required: false,
  description:
    'Önerilir. Her yeni işlem için benzersiz bir değer (ör. UUID). Aynı anahtarla tekrar ' +
    'gönderilen istek yeniden işlenmez, ilk sonucu döner (Idempotent-Replayed: true).',
});

@ApiTags('Transactions')
@ApiSessionAuth()
@ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Validasyon hatası' })
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly transactionsService: TransactionsService,
    private readonly listService: TransactionListService,
    private readonly batchService: BatchTransferService,
    private readonly access: AccessPolicy,
  ) {}

  @Post('deposit')
  @IdempotencyHeaderDoc
  @ApiOperation({
    summary: 'Hesaba para yükle (çalışan veya hesabın sahibi)',
    description:
      'Müşteri sadece kendi hesabına yatırabilir; başkasının hesabı için 404 döner. ' +
      'Çalışan rolü API üzerinden her hesaba yatırabilir (demo verisi ve testler bunu kullanır).',
  })
  @ApiCreatedResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'Hesap bulunamadı (müşteri için: hesap kendisine ait değil)',
  })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponseDto,
    description: 'İş kuralı ihlali (ACCOUNT_INACTIVE). İşlem FAILED olarak kaydedilir.',
  })
  async deposit(
    @Body() dto: DepositDto,
    @IdempotencyKey() key: string | undefined,
    @CurrentUser() user: SessionUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TransactionResponseDto> {
    await this.access.assertAccountAccess(user, dto.accountId);
    return this.respond(res, await this.transactionsService.deposit(dto, key, user.id));
  }

  @Post('withdraw')
  @IdempotencyHeaderDoc
  @ApiOperation({
    summary: 'Hesaptan para çek (çalışan veya hesabın sahibi)',
    description:
      'Müşteri sadece kendi hesabından çekebilir; başkasının hesabı için 404 döner. ' +
      'Çalışan rolü API üzerinden her hesaptan çekebilir.',
  })
  @ApiCreatedResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'Hesap bulunamadı' })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponseDto,
    description:
      'İş kuralı ihlali (INSUFFICIENT_BALANCE, ACCOUNT_INACTIVE). İşlem FAILED olarak kaydedilir.',
  })
  async withdraw(
    @Body() dto: WithdrawDto,
    @IdempotencyKey() key: string | undefined,
    @CurrentUser() user: SessionUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TransactionResponseDto> {
    await this.access.assertAccountAccess(user, dto.accountId);
    return this.respond(res, await this.transactionsService.withdraw(dto, key, user.id));
  }

  @Post('transfer')
  @IdempotencyHeaderDoc
  @ApiOperation({
    summary: 'Para transferi (çalışan veya kaynak hesabın sahibi)',
    description:
      'Hedef hesap ID (targetAccountId) veya IBAN (targetAccountNumber) ile verilir. ' +
      "Müşteri sadece kendi hesabından, herhangi bir IBAN'a gönderebilir.",
  })
  @ApiCreatedResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'Hesap bulunamadı' })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'Aynı istek hâlâ işleniyor' })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponseDto,
    description:
      'İş kuralı ihlali (INSUFFICIENT_BALANCE, ACCOUNT_INACTIVE, CURRENCY_MISMATCH, ' +
      'SAME_ACCOUNT_TRANSFER). İşlem FAILED olarak kaydedilir.',
  })
  async transfer(
    @Body() dto: TransferDto,
    @IdempotencyKey() key: string | undefined,
    @CurrentUser() user: SessionUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TransactionResponseDto> {
    await this.access.assertAccountAccess(user, dto.sourceAccountId);
    return this.respond(res, await this.transactionsService.transfer(dto, key, user.id));
  }

  @Post('batch-transfer')
  @IdempotencyHeaderDoc
  @ApiOperation({
    summary: 'Toplu transfer (çalışan veya kaynak hesabın sahibi)',
    description:
      'Bir hesaptan en fazla 100 alıcıya tek seferde (ör. maaş ödemesi). Ya hep ya hiç: bir kalem ' +
      'bile kurala uymazsa hiçbir para hareket etmez, hata detayında kalemin sırası (itemIndex) ' +
      'döner ve kalemler FAILED olarak kaydedilir. Her alıcı için ayrı bir TRANSFER işlemi oluşur.',
  })
  @ApiCreatedResponse({ type: BatchTransferResultDto })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'Kaynak veya alıcı hesap bulunamadı',
  })
  @ApiUnprocessableEntityResponse({
    type: ErrorResponseDto,
    description:
      'İş kuralı ihlali (INSUFFICIENT_BALANCE, ACCOUNT_INACTIVE, CURRENCY_MISMATCH, ' +
      'SAME_ACCOUNT_TRANSFER). Kalemler FAILED olarak kaydedilir.',
  })
  async batchTransfer(
    @Body() dto: BatchTransferDto,
    @IdempotencyKey() key: string | undefined,
    @CurrentUser() user: SessionUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BatchTransferResultDto> {
    await this.access.assertAccountAccess(user, dto.sourceAccountId);
    const { result, replayed } = await this.batchService.execute(dto, key, user.id);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result;
  }

  @Get('reference/:referenceNo')
  @ApiOperation({ summary: 'İşlem numarasıyla işlem detayı' })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  async findByReference(
    @Param('referenceNo') referenceNo: string,
    @CurrentUser() user: SessionUser,
  ): Promise<TransactionResponseDto> {
    const tx = await this.transactionsService.findByReference(referenceNo);
    await this.access.assertTransactionAccess(user, tx);
    return tx;
  }

  @Get()
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({
    summary: 'Tüm işlemler (çalışan)',
    description:
      'Tarih, tür, durum, para birimi, tutar aralığı ve arama (işlem numarası veya IBAN) ile ' +
      'filtrelenebilir; sayfalı ve sıralanabilir.',
  })
  @ApiOkResponse({ type: TransactionListDto })
  findAll(@Query() query: TransactionListQueryDto): Promise<KeysetPage<TransactionListItemDto>> {
    return this.listService.find(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'İşlem detayı' })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SessionUser,
  ): Promise<TransactionResponseDto> {
    const tx = await this.transactionsService.findOne(id);
    await this.access.assertTransactionAccess(user, tx);
    return tx;
  }

  private respond(res: Response, result: ExecutionResult): TransactionResponseDto {
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.transaction;
  }
}

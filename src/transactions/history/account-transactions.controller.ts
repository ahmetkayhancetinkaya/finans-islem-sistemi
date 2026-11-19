import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AccessPolicy } from '../../auth/access-policy.service';
import { ApiSessionAuth } from '../../auth/api-auth.decorator';
import { CurrentUser } from '../../auth/decorators';
import { SessionUser } from '../../auth/session-user';
import { ErrorResponseDto } from '../../common/dto/error-response.dto';
import { KeysetPage } from '../../common/dto/keyset-pagination';
import { AccountTransactionDto, AccountTransactionListDto } from './dto/account-transaction.dto';
import { TransactionHistoryQueryDto } from './dto/transaction-history-query.dto';
import { TransactionHistoryService } from './transaction-history.service';

@ApiTags('Transaction History')
@ApiSessionAuth()
@ApiParam({ name: 'accountId', format: 'uuid' })
@Controller('accounts/:accountId/transactions')
export class AccountTransactionsController {
  constructor(
    private readonly historyService: TransactionHistoryService,
    private readonly access: AccessPolicy,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Hesap bazlı işlem geçmişi',
    description:
      'Tarih aralığı, tür, durum, yön ve tutar aralığına göre filtrelenebilir; sayfalı ve ' +
      'sıralanabilir. Başarısız işlemler de listelenir. Örnek: ' +
      '?startDate=2026-11-01&endDate=2026-11-30&type=TRANSFER&minAmount=100&sortBy=amount&sortOrder=desc',
  })
  @ApiOkResponse({ type: AccountTransactionListDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Geçersiz filtre' })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'Hesap bulunamadı' })
  async findAll(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Query() query: TransactionHistoryQueryDto,
    @CurrentUser() user: SessionUser,
  ): Promise<KeysetPage<AccountTransactionDto>> {
    await this.access.assertAccountAccess(user, accountId);
    return this.historyService.findByAccount(accountId, query);
  }
}

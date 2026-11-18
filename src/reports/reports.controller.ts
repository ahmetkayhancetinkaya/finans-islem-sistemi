import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { DateRangeQueryDto, PeriodicReportQueryDto, ReportQueryDto } from './dto/report-query.dto';
import {
  AccountReportDto,
  PeriodicReportDto,
  SummaryReportDto,
  TransactionStatsDto,
} from './dto/report-response.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiSessionAuth()
@ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Geçersiz parametre' })
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly access: AccessPolicy,
  ) {}

  @Get('summary')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({
    summary: 'Toplam para girişi ve çıkışı',
    description:
      'Para birimi bazında: başarılı yüklemeler (giriş), çekimler (çıkış), net akış ve ' +
      'transfer hacmi; ayrıca durumlara göre işlem sayıları.',
  })
  @ApiOkResponse({ type: SummaryReportDto })
  getSummary(@Query() query: ReportQueryDto): Promise<SummaryReportDto> {
    return this.reportsService.getSummary(query);
  }

  @Get('periodic')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({
    summary: 'Günlük, haftalık veya aylık işlem raporu',
    description:
      'Her dönem için tür bazında hacim ve başarılı/başarısız sayıları. İşlem olmayan ' +
      'dönemler sıfır değerlerle döner. Haftalar pazartesi başlar; tüm dönemler UTC.',
  })
  @ApiOkResponse({ type: PeriodicReportDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'accountId verildi ama hesap yok' })
  getPeriodic(@Query() query: PeriodicReportQueryDto): Promise<PeriodicReportDto> {
    return this.reportsService.getPeriodicReport(query);
  }

  @Get('transaction-stats')
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({
    summary: 'Başarılı ve başarısız işlem istatistikleri',
    description: 'Genel ve tür bazında başarı oranları, en sık başarısızlık sebepleri.',
  })
  @ApiOkResponse({ type: TransactionStatsDto })
  getTransactionStats(@Query() query: ReportQueryDto): Promise<TransactionStatsDto> {
    return this.reportsService.getTransactionStats(query);
  }

  @Get('accounts/:accountId')
  @ApiOperation({
    summary: 'Hesap bazlı finansal hareket raporu',
    description:
      'Dönem başı/sonu bakiye, toplam giriş/çıkış, hareket türleri ve mutabakat kontrolü ' +
      '(güncel bakiye = tüm ledger hareketlerinin toplamı).',
  })
  @ApiOkResponse({ type: AccountReportDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'Hesap bulunamadı' })
  async getAccountReport(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Query() query: DateRangeQueryDto,
    @CurrentUser() user: SessionUser,
  ): Promise<AccountReportDto> {
    await this.access.assertAccountAccess(user, accountId);
    return this.reportsService.getAccountReport(accountId, query);
  }
}

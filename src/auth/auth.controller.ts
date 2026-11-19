import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Request, Response } from 'express';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { BusinessException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { SESSION_COOKIE_NAME } from '../common/setup-session';
import { AuthService } from './auth.service';
import { CurrentUser, Public, Roles } from './decorators';
import {
  CreateCustomerLoginDto,
  LoginDto,
  MeResponseDto,
  RegisterDto,
  RegisterEmployeeDto,
} from './dto/auth.dto';
import { SessionUser } from './session-user';
import { securityEvent } from './security-events';
import { destroySession, establishSession } from './session.utils';

@ApiTags('Auth')
@ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Validasyon hatası' })
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Giriş yap',
    description: `Başarılı girişte \`${SESSION_COOKIE_NAME}\` oturum çerezi (httpOnly) döner.`,
  })
  @ApiOkResponse({ type: MeResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto, description: 'INVALID_CREDENTIALS' })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'ACCOUNT_DISABLED veya ROLE_MISMATCH (yanlış sekmeden giriş)',
  })
  @ApiTooManyRequestsResponse({
    type: ErrorResponseDto,
    description: 'TOO_MANY_LOGIN_ATTEMPTS: 15 dk içinde 5 başarısız deneme',
  })
  async login(@Body() dto: LoginDto, @Req() req: Request): Promise<MeResponseDto> {
    const user = await this.authService.validateCredentials(dto.email, dto.password, dto.role);
    await establishSession(req, this.authService.toSessionUser(user));
    return this.currentUserOrThrow(user.id);
  }

  @Public()
  @Post('register')
  @ApiOperation({
    summary: 'Müşteri olarak kayıt ol',
    description: 'Müşteri kaydı ve kullanıcı birlikte oluşturulur, kullanıcı otomatik giriş yapar.',
  })
  @ApiCreatedResponse({ type: MeResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'EMAIL_ALREADY_REGISTERED' })
  async register(@Body() dto: RegisterDto, @Req() req: Request): Promise<MeResponseDto> {
    const user = await this.authService.register(dto);
    await establishSession(req, this.authService.toSessionUser(user));
    return this.currentUserOrThrow(user.id);
  }

  @Public()
  @Post('register/employee')
  @ApiOperation({
    summary: 'Banka çalışanı olarak kayıt ol (davet kodu gerekir)',
    description:
      'Davet kodu sunucudaki EMPLOYEE_INVITE_CODE ayarıdır; tanımlı değilse kayıt kapalıdır.',
  })
  @ApiCreatedResponse({ type: MeResponseDto })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'INVALID_INVITE_CODE veya EMPLOYEE_SIGNUP_DISABLED',
  })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'EMAIL_ALREADY_REGISTERED' })
  async registerEmployee(
    @Body() dto: RegisterEmployeeDto,
    @Req() req: Request,
  ): Promise<MeResponseDto> {
    const user = await this.authService.registerEmployee(dto, req.ip ?? 'unknown');
    await establishSession(req, this.authService.toSessionUser(user));
    return this.currentUserOrThrow(user.id);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Çıkış yap', description: 'Oturum sunucu tarafında silinir.' })
  @ApiNoContentResponse()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const userId = req.session?.user?.id;
    await destroySession(req);
    if (userId) securityEvent('logout', { userId });
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  }

  @Get('me')
  @ApiCookieAuth(SESSION_COOKIE_NAME)
  @ApiOperation({ summary: 'Oturumdaki kullanıcı' })
  @ApiOkResponse({ type: MeResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto, description: 'UNAUTHENTICATED' })
  me(@CurrentUser() user: SessionUser): Promise<MeResponseDto> {
    return this.currentUserOrThrow(user.id);
  }

  private async currentUserOrThrow(userId: string): Promise<MeResponseDto> {
    const me = await this.authService.findActiveUser(userId);
    if (!me) {
      throw new BusinessException(
        ErrorCode.UNAUTHENTICATED,
        'Oturum geçersiz, lütfen tekrar giriş yapın',
        HttpStatus.UNAUTHORIZED,
      );
    }
    return me;
  }
}

/** Çalışanın, şubede kaydedilmiş bir müşteriye giriş bilgisi tanımlaması. */
@ApiTags('Auth')
@ApiCookieAuth(SESSION_COOKIE_NAME)
@ApiParam({ name: 'customerId', format: 'uuid' })
@Controller('customers/:customerId/login')
export class CustomerLoginController {
  constructor(private readonly authService: AuthService) {}

  @Post()
  @Roles(UserRole.EMPLOYEE)
  @ApiOperation({
    summary: 'Müşteriye giriş bilgisi tanımla (çalışan)',
    description: 'Müşterinin e-postası kullanıcı adı olur; şifreyi çalışan belirler.',
  })
  @ApiCreatedResponse({ type: MeResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto, description: 'Müşteri bulunamadı' })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'Müşterinin zaten giriş bilgisi var',
  })
  async create(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: CreateCustomerLoginDto,
  ): Promise<MeResponseDto> {
    const user = await this.authService.createCustomerLogin(customerId, dto.password);
    return (await this.authService.findActiveUser(user.id)) as MeResponseDto;
  }
}

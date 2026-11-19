import { HttpStatus, Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { User, UserRole } from '@prisma/client';
import {
  BusinessException,
  ResourceNotFoundException,
} from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { isPrismaError, PrismaErrorCode } from '../common/utils/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { MeResponseDto, RegisterDto, RegisterEmployeeDto } from './dto/auth.dto';
import { LoginThrottleService } from './login-throttle.service';
import { getDummyHash, hashPassword, verifyPassword } from './password';
import { maskEmail, securityEvent } from './security-events';
import { SessionUser } from './session-user';

@Traced()
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: LoginThrottleService,
    private readonly config: ConfigService,
  ) {}

  /**
   * E-posta ve şifreyi doğrular.
   *
   * Kayıtlı olmayan e-posta ile yanlış şifre aynı hatayı (401 INVALID_CREDENTIALS) ve yaklaşık
   * aynı sürede döner: saldırgan hangi e-postaların sistemde olduğunu öğrenemez.
   */
  async validateCredentials(
    email: string,
    password: string,
    expectedRole?: UserRole,
  ): Promise<User> {
    try {
      await this.throttle.assertNotLocked(email);
    } catch (error) {
      securityEvent('login_blocked', { email: maskEmail(email) });
      throw error;
    }

    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordOk = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), password);

    if (!user || !passwordOk) {
      const attempts = await this.throttle.registerFailure(email);
      // Log içeride kalır: kullanıcı yok / şifre yanlış ayrımı sadece burada yapılır, cevapta değil
      securityEvent('login_failed', {
        email: maskEmail(email),
        reason: user ? 'wrong_password' : 'unknown_user',
        attempts,
      });
      throw new BusinessException(
        ErrorCode.INVALID_CREDENTIALS,
        'E-posta veya şifre hatalı',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Şifre doğruysa hesap durumunu söylemek güvenlidir.
    if (!user.isActive) {
      securityEvent('login_disabled_account', { userId: user.id });
      throw new BusinessException(
        ErrorCode.ACCOUNT_DISABLED,
        'Kullanıcı hesabı devre dışı. Lütfen bankanızla iletişime geçin.',
        HttpStatus.FORBIDDEN,
      );
    }

    // Doğru şifreyle yanlış sekmeden (müşteri/çalışan) giriş: hangi taraf olduğunu söylemek güvenli.
    if (expectedRole && user.role !== expectedRole) {
      securityEvent('login_role_mismatch', { userId: user.id, role: user.role, expectedRole });
      throw new BusinessException(
        ErrorCode.ROLE_MISMATCH,
        user.role === UserRole.EMPLOYEE
          ? 'Bu bir banka çalışanı hesabı. Lütfen "Banka çalışanı" girişini kullanın.'
          : 'Bu bir müşteri hesabı. Lütfen "Müşteri" girişini kullanın.',
        HttpStatus.FORBIDDEN,
        { actualRole: user.role },
      );
    }

    await this.throttle.reset(email);
    securityEvent('login_succeeded', { userId: user.id, role: user.role });
    return this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  }

  /**
   * Müşterinin kendi kendine kaydı: müşteri kaydı ve kullanıcı tek bir veritabanı
   * transaction'ında oluşturulur (biri başarısız olursa ikisi de oluşmaz).
   *
   * Bu e-postayla bir müşteri kaydı zaten varsa (ör. şubede açılmış) kayıt reddedilir:
   * aksi halde e-postayı bilen herkes başkasının müşteri kaydını sahiplenebilirdi.
   * Böyle müşterilere giriş bilgisini banka çalışanı tanımlar.
   */
  async register(dto: RegisterDto): Promise<User> {
    const { password, ...customerData } = dto;
    const passwordHash = await hashPassword(password);

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const customer = await tx.customer.create({ data: customerData });
        return tx.user.create({
          data: {
            email: customerData.email,
            passwordHash,
            role: UserRole.CUSTOMER,
            customerId: customer.id,
            lastLoginAt: new Date(),
          },
        });
      });
      securityEvent('customer_registered', { userId: user.id });
      return user;
    } catch (error) {
      if (isPrismaError(error, PrismaErrorCode.UniqueViolation)) {
        throw new BusinessException(
          ErrorCode.EMAIL_ALREADY_REGISTERED,
          'Bu e-posta adresi zaten kayıtlı',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  /**
   * Banka çalışanının kendi kendine kaydı. Bankanın verdiği davet kodu olmadan kimse kendini
   * çalışan olarak kaydedemez. Yanlış kod denemeleri IP başına sınırlanır (kod tahmin edilemesin).
   */
  async registerEmployee(dto: RegisterEmployeeDto, clientIp: string): Promise<User> {
    const expected = this.config.get<string>('EMPLOYEE_INVITE_CODE');
    if (!expected) {
      throw new BusinessException(
        ErrorCode.EMPLOYEE_SIGNUP_DISABLED,
        'Çalışan kaydı bu ortamda kapalı',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.throttle.assertNotLocked(clientIp, 'auth:invite');
    if (!constantTimeEquals(dto.inviteCode, expected)) {
      await this.throttle.registerFailure(clientIp, 'auth:invite');
      securityEvent('invite_code_rejected', { ip: clientIp });
      throw new BusinessException(
        ErrorCode.INVALID_INVITE_CODE,
        'Davet kodu geçersiz',
        HttpStatus.FORBIDDEN,
      );
    }

    try {
      const user = await this.prisma.user.create({
        data: {
          email: dto.email,
          passwordHash: await hashPassword(dto.password),
          role: UserRole.EMPLOYEE,
          lastLoginAt: new Date(),
        },
      });
      securityEvent('employee_registered', { userId: user.id, ip: clientIp });
      return user;
    } catch (error) {
      if (isPrismaError(error, PrismaErrorCode.UniqueViolation)) {
        throw new BusinessException(
          ErrorCode.EMAIL_ALREADY_REGISTERED,
          'Bu e-posta adresi zaten kayıtlı',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  /**
   * Çalışanın, şubede açılmış bir müşteriye giriş bilgisi tanımlaması. Kullanıcı adı
   * müşterinin e-postasıdır; bir müşterinin en fazla bir kullanıcısı olabilir.
   */
  async createCustomerLogin(customerId: string, password: string): Promise<User> {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) {
      throw new ResourceNotFoundException(ErrorCode.CUSTOMER_NOT_FOUND, 'Müşteri bulunamadı');
    }

    try {
      const user = await this.prisma.user.create({
        data: {
          email: customer.email,
          passwordHash: await hashPassword(password),
          role: UserRole.CUSTOMER,
          customerId: customer.id,
        },
      });
      securityEvent('customer_login_created', { userId: user.id, customerId });
      return user;
    } catch (error) {
      if (isPrismaError(error, PrismaErrorCode.UniqueViolation)) {
        throw new BusinessException(
          ErrorCode.EMAIL_ALREADY_REGISTERED,
          'Bu müşterinin veya bu e-postanın zaten bir giriş bilgisi var',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  /** Oturumdaki kullanıcının güncel bilgisi. Kullanıcı silinmiş/devre dışıysa null. */
  async findActiveUser(userId: string): Promise<MeResponseDto | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { customer: { select: { id: true, firstName: true, lastName: true } } },
    });
    if (!user || !user.isActive) return null;

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      customer: user.customer,
      lastLoginAt: user.lastLoginAt,
    };
  }

  toSessionUser(user: User): SessionUser {
    return { id: user.id, role: user.role, customerId: user.customerId };
  }
}

/**
 * Sabit sürede karşılaştırma: normal `===` ilk farklı karakterde durur; cevap süresinden kodun
 * kaç karakterinin doğru olduğu tahmin edilebilir. Önce SHA-256 alınır ki uzunluklar eşit olsun.
 */
function constantTimeEquals(a: string, b: string): boolean {
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(a), digest(b));
}

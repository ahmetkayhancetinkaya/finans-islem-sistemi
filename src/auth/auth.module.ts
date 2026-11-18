import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessPolicy } from './access-policy.service';
import { ActiveUserService } from './active-user.service';
import { AuthController, CustomerLoginController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { LoginThrottleService } from './login-throttle.service';

/**
 * Kimlik doğrulama ve yetkilendirme. Global: AccessPolicy her modülde kullanılabilir,
 * AuthGuard tüm endpoint'lere otomatik uygulanır.
 */
@Global()
@Module({
  controllers: [AuthController, CustomerLoginController],
  providers: [
    AuthService,
    LoginThrottleService,
    ActiveUserService,
    AccessPolicy,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AuthService, AccessPolicy, ActiveUserService],
})
export class AuthModule {}

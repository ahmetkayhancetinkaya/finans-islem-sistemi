import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { Request } from 'express';
import { BusinessException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { ActiveUserService } from './active-user.service';
import { IS_PUBLIC_KEY, ROLES_KEY } from './decorators';
import { withSpan } from '../tracing/tracer';
import { securityEvent } from './security-events';
import { destroySession } from './session.utils';

/**
 * Tüm uygulamaya uygulanan (global) giriş ve rol kontrolü.
 *
 *  1. @Public() ile işaretli değilse geçerli bir oturum gerekir (yoksa 401).
 *  2. Oturumdaki kullanıcı veritabanından doğrulanır; silinmiş/devre dışıysa oturum kapatılır (401).
 *  3. @Roles(...) varsa kullanıcının rolü listede olmalı (yoksa 403).
 *
 * Sahiplik kontrolleri (müşteri sadece kendi hesabını görür) AccessPolicy'dedir.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly activeUsers: ActiveUserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);

    return withSpan(
      'AuthGuard',
      'guard',
      { 'auth.public': !!isPublic, 'auth.required_roles': roles?.join(', ') ?? 'oturum yeterli' },
      async (span) => {
        if (isPublic) return true;
        const allowed = await this.check(context, roles);
        const user = context.switchToHttp().getRequest<Request>().user;
        span.setAttribute('auth.user_role', user?.role ?? '-');
        return allowed;
      },
    );
  }

  private async check(context: ExecutionContext, roles: UserRole[] | undefined): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const sessionUser = request.session?.user;
    if (!sessionUser) throw unauthenticated();

    const user = await this.activeUsers.resolve(sessionUser.id);
    if (!user) {
      // Oturum açıkken kullanıcı devre dışı bırakılmış/silinmiş: oturum hemen sonlandırılır
      securityEvent('session_revoked', { userId: sessionUser.id });
      await destroySession(request);
      throw unauthenticated();
    }
    request.user = user;

    if (roles && !roles.includes(user.role)) {
      throw new BusinessException(
        ErrorCode.FORBIDDEN,
        'Bu işlem için yetkiniz yok',
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}

function unauthenticated(): BusinessException {
  return new BusinessException(
    ErrorCode.UNAUTHENTICATED,
    'Bu işlem için giriş yapmalısınız',
    HttpStatus.UNAUTHORIZED,
  );
}

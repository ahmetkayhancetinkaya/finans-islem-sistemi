import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Request } from 'express';
import { SessionUser } from './session-user';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const ROLES_KEY = 'auth:roles';

/**
 * Giriş gerektirmeyen endpoint. Varsayılan kapalıdır: bu işaret konmayan her endpoint
 * oturum ister. Yeni eklenen bir endpoint unutulursa açık kalmaz, kapalı kalır.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Endpoint'i belirli rollere kısıtlar, örn. @Roles(UserRole.EMPLOYEE) */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

/** Controller metodunda doğrulanmış kullanıcıyı verir: `me(@CurrentUser() user: SessionUser)` */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SessionUser =>
    ctx.switchToHttp().getRequest<Request>().user as SessionUser,
);

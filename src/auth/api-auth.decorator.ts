import { applyDecorators } from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { SESSION_COOKIE_NAME } from '../common/setup-session';

/** Swagger: oturum çerezi gerektiren controller'ların ortak dokümantasyonu. */
export const ApiSessionAuth = () =>
  applyDecorators(
    ApiCookieAuth(SESSION_COOKIE_NAME),
    ApiUnauthorizedResponse({
      type: ErrorResponseDto,
      description: 'UNAUTHENTICATED: giriş gerekli',
    }),
    ApiForbiddenResponse({ type: ErrorResponseDto, description: 'FORBIDDEN: rol yetkisi yok' }),
  );

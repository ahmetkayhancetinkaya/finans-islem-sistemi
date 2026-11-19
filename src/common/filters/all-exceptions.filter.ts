import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { BusinessException } from '../exceptions/business.exception';
import { withSpan } from '../../tracing/tracer';
import { ErrorCode } from '../exceptions/error-codes';
import {
  isPrismaError,
  isTransientDbError,
  PrismaErrorCode,
  uniqueViolationTarget,
} from '../utils/prisma-errors';

/** 401, 403 ve 429: uyarı seviyesinde güvenlik olayı olarak loglanır */
const SECURITY_STATUSES = new Set([
  HttpStatus.UNAUTHORIZED,
  HttpStatus.FORBIDDEN,
  HttpStatus.TOO_MANY_REQUESTS,
]);

/** Tüm hata cevaplarının ortak şekli. */
export interface ErrorResponseBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  path: string;
  timestamp: string;
}

/**
 * Uygulamadan çıkan her hatayı tek tip bir JSON gövdesine çevirir.
 * Beklenmeyen hatalarda iç detaylar istemciye sızdırılmaz, sadece loglanır.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    const body = this.toErrorBody(exception, request.url);

    if (body.statusCode >= 500) {
      this.logger.error(
        { msg: 'unhandled_error', method: request.method, path: request.path, code: body.code },
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else if (SECURITY_STATUSES.has(body.statusCode)) {
      // Güvenlik açısından anlamlı reddedilmeler: yetkisiz/yasak erişim denemeleri, istek sınırı
      this.logger.warn({
        msg: 'access_denied',
        method: request.method,
        path: request.path,
        status: body.statusCode,
        code: body.code,
        userId: request.user?.id ?? request.session?.user?.id,
        ip: request.ip,
      });
    }

    // İstek akışı panelinde: hatanın standart cevaba nasıl çevrildiği
    withSpan(
      `AllExceptionsFilter → ${body.statusCode} ${body.code}`,
      'filter',
      { 'error.code': body.code, 'http.response.status_code': body.statusCode },
      () => undefined,
    );

    if (body.code === ErrorCode.SERVICE_BUSY) response.setHeader('Retry-After', '1');
    response.status(body.statusCode).json(body);
  }

  private toErrorBody(exception: unknown, path: string): ErrorResponseBody {
    const timestamp = new Date().toISOString();

    if (exception instanceof BusinessException) {
      return {
        statusCode: exception.getStatus(),
        code: exception.code,
        message: exception.message,
        details: exception.details,
        path,
        timestamp,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      const rawMessage =
        typeof res === 'string' ? res : (res as { message?: string | string[] }).message;

      // ValidationPipe hataları dizi olarak gelir: alan bazlı detay olarak döndürülür.
      if (Array.isArray(rawMessage)) {
        return {
          statusCode: status,
          code: ErrorCode.VALIDATION_ERROR,
          message: 'İstek doğrulanamadı',
          details: rawMessage,
          path,
          timestamp,
        };
      }

      return {
        statusCode: status,
        code: this.codeForStatus(status),
        message: rawMessage ?? exception.message,
        path,
        timestamp,
      };
    }

    // Yük altındaki geçici hatalar (kilit bekleme, havuz dolu, deadlock): 503 + Retry-After,
    // istemci kısa süre sonra aynı Idempotency-Key ile güvenle tekrar deneyebilir.
    if (isTransientDbError(exception)) {
      return {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: ErrorCode.SERVICE_BUSY,
        message: 'Sistem şu an yoğun, lütfen birkaç saniye sonra tekrar deneyin',
        path,
        timestamp,
      };
    }

    // Servislerin özel olarak yakalamadığı Prisma hataları için güvenli varsayılanlar.
    if (isPrismaError(exception, PrismaErrorCode.UniqueViolation)) {
      return {
        statusCode: HttpStatus.CONFLICT,
        code: ErrorCode.CONFLICT,
        message: 'Kayıt zaten mevcut',
        details: { fields: uniqueViolationTarget(exception) },
        path,
        timestamp,
      };
    }
    if (isPrismaError(exception, PrismaErrorCode.RecordNotFound)) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        code: ErrorCode.NOT_FOUND,
        message: 'Kayıt bulunamadı',
        path,
        timestamp,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL_ERROR,
      message: 'Beklenmeyen bir hata oluştu',
      path,
      timestamp,
    };
  }

  private codeForStatus(status: number): ErrorCode {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return ErrorCode.VALIDATION_ERROR;
      case HttpStatus.NOT_FOUND:
        return ErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ErrorCode.CONFLICT;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ErrorCode.TOO_MANY_REQUESTS;
      default:
        return status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.VALIDATION_ERROR;
    }
  }
}

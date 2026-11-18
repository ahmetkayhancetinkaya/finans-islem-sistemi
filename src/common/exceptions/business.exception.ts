import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-codes';

/**
 * İş kuralı ihlallerini (yetersiz bakiye, pasif hesap vb.) temsil eden temel hata sınıfı.
 * Servis katmanı HTTP detaylarını bilmeden bu hatayı fırlatır; global filtre onu
 * standart hata cevabına çevirir.
 */
export class BusinessException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY,
    public readonly details?: Record<string, unknown>,
  ) {
    super({ code, message, details }, status);
  }
}

/** DTO'larla ifade edilemeyen, alanlar arası validasyon hataları (ör. başlangıç > bitiş). */
export class ValidationException extends BusinessException {
  constructor(message: string) {
    super(ErrorCode.VALIDATION_ERROR, message, HttpStatus.BAD_REQUEST);
  }
}

export class ResourceNotFoundException extends BusinessException {
  constructor(code: ErrorCode, message: string) {
    super(code, message, HttpStatus.NOT_FOUND);
  }
}

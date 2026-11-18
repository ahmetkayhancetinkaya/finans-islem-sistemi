import { BadRequestException, createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_\-.:]{8,64}$/;

/**
 * Opsiyonel Idempotency-Key header'ını okur ve doğrular.
 * İstemci her yeni işlem için benzersiz bir anahtar (ör. UUID) üretir; ağ hatası sonrası
 * aynı anahtarla tekrar gönderilen istek ikinci kez para hareketi yaratmaz.
 */
export const IdempotencyKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<Request>();
    const raw = request.headers[IDEMPOTENCY_HEADER.toLowerCase()];
    if (raw === undefined) return undefined;

    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!IDEMPOTENCY_KEY_REGEX.test(value)) {
      throw new BadRequestException(
        `${IDEMPOTENCY_HEADER} 8-64 karakter olmalı ve sadece harf, rakam, - _ . : içermeli`,
      );
    }
    return value;
  },
);

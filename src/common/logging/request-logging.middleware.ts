import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { runWithRequestContext } from './request-context';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Dışarıdan gelen istek kimliği sadece güvenli karakterlerdeyse kabul edilir (log enjeksiyonuna karşı) */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

const logger = new Logger('HTTP');

/**
 * Her isteğe bir kimlik verir (gelen X-Request-Id geçerliyse o kullanılır, değilse yeni UUID),
 * yanıta X-Request-Id başlığı olarak ekler ve istek bitince tek satırlık bir erişim logu yazar:
 * yöntem, adres (sorgu parametreleri hariç: kişisel veri içerebilir), durum, süre, kullanıcı.
 * İstek boyunca yazılan tüm loglara aynı requestId eklenir (bkz. JsonLogger).
 */
export function requestLoggingMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header(REQUEST_ID_HEADER);
  const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  const startedAt = process.hrtime.bigint();
  res.setHeader(REQUEST_ID_HEADER, requestId);

  runWithRequestContext({ requestId }, () => {
    res.on('finish', () => {
      const entry = {
        msg: 'http_request',
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e4) / 100,
        userId: req.user?.id ?? req.session?.user?.id,
        ip: req.ip,
      };
      // Sağlık kontrolü her birkaç saniyede bir gelir: normal seviyede log kalabalığı yapmasın
      if (entry.path.endsWith('/health')) logger.debug(entry);
      else if (res.statusCode >= 500) logger.error(entry);
      else logger.log(entry);
    });
    next();
  });
}

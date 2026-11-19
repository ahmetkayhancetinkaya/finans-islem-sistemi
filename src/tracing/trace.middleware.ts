import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { NextFunction, Request, Response } from 'express';
import { traceStore } from './trace-store';
import { LAYER_ATTRIBUTE, tracer } from './tracer';

export const TRACE_HEADER = 'X-Trace-Id';

/**
 * Her API isteği için kök span'i açar ve trace kimliğini cevap başlığına (X-Trace-Id) yazar.
 * Arayüz bu kimlikle isteğin tüm akışını sorgular. Oturum middleware'inden ÖNCE kaydedilir:
 * oturumun Redis'ten okunması da akışta görünür.
 */
export function traceMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Akış panelinin kendi istekleri ve API dışı adresler izlenmez
  if (!req.path.startsWith('/api/') || req.path.startsWith('/api/v1/dev/')) return next();

  const span = tracer.startSpan(`HTTP ${req.method} ${req.path}`, {
    attributes: {
      [LAYER_ATTRIBUTE]: 'http',
      'http.request.method': req.method,
      'url.path': req.path,
      'url.query': Object.keys(req.query).join(','),
      'http.request.idempotency_key': req.headers['idempotency-key'] ? 'var' : 'yok',
    },
  });
  res.setHeader(TRACE_HEADER, span.spanContext().traceId);

  res.on('finish', () => {
    span.setAttribute('http.response.status_code', res.statusCode);
    const length = res.getHeader('content-length');
    if (length) span.setAttribute('http.response.body.size', Number(length));
    if (res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    // Trace'i sadece isteği yapan (giriş yapmış) oturum görebilir
    if (req.session?.user && req.sessionID) {
      traceStore.setOwner(span.spanContext().traceId, req.sessionID);
    }
    span.end();
  });

  context.with(trace.setSpan(context.active(), span), next);
}

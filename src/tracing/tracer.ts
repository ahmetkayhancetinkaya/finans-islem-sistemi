import { Attributes, context, Span, SpanStatusCode, trace } from '@opentelemetry/api';

/**
 * İstek akışı (request tracing) yardımcıları.
 *
 * Her HTTP isteği bir OpenTelemetry "trace"i olur; guard, validasyon, controller, servis,
 * Redis ve veritabanı adımları bu trace'in alt "span"leridir. Arayüzdeki istek akışı paneli
 * bu ağacı gösterir.
 */
export const tracer = trace.getTracer('finans-islem-sistemi');

/** Panelde adımın hangi katmanda gösterileceği */
export type TraceLayer =
  'http' | 'redis' | 'guard' | 'validation' | 'controller' | 'service' | 'filter';

export const LAYER_ATTRIBUTE = 'fis.layer';

let enabled = false;

/** Tracing kapalıyken span'ler hiç oluşturulmaz: performans maliyeti yok. */
export function isTracingEnabled(): boolean {
  return enabled;
}

export function setTracingEnabled(value: boolean): void {
  enabled = value;
}

/**
 * Bir işi span içinde çalıştırır. İçeride oluşan span'ler (ör. Prisma sorguları) otomatik
 * olarak bu span'in alt adımı olur. Hata olursa span hatalı işaretlenir ve hata aynen iletilir.
 */
export function withSpan<T>(
  name: string,
  layer: TraceLayer,
  attributes: Attributes,
  fn: (span: Span) => T,
): T {
  if (!enabled) return fn(NOOP_SPAN);

  return tracer.startActiveSpan(
    name,
    { attributes: { ...attributes, [LAYER_ATTRIBUTE]: layer } },
    (span) => {
      const fail = (error: unknown) => {
        span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage(error) });
        span.end();
        throw error;
      };
      try {
        const result = fn(span);
        if (result instanceof Promise) {
          return result.then((value) => {
            span.end();
            return value;
          }, fail) as T;
        }
        span.end();
        return result;
      } catch (error) {
        return fail(error);
      }
    },
  );
}

/** Zaten açık olan (ör. HTTP) span'e bilgi eklemek için */
export function activeSpan(): Span | undefined {
  return enabled ? trace.getSpan(context.active()) : undefined;
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'getResponse' in error) {
    const response = (error as { getResponse: () => unknown }).getResponse();
    if (response && typeof response === 'object' && 'code' in response) {
      return String((response as { code: unknown }).code);
    }
  }
  return error instanceof Error ? error.message : String(error);
}

const NOOP_SPAN = trace.wrapSpanContext({
  traceId: '00000000000000000000000000000000',
  spanId: '0000000000000000',
  traceFlags: 0,
});

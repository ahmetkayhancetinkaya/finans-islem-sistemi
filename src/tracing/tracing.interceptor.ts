import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { context, Span, SpanStatusCode, trace } from '@opentelemetry/api';
import { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { errorMessage, isTracingEnabled, LAYER_ATTRIBUTE, tracer } from './tracer';

/**
 * Controller metodunu span ile sarar (ör. "CustomersController.findAll"). Servis ve veritabanı
 * adımları bu span'in altında görünür. Dönen verinin özeti (kaç kayıt) de yazılır.
 */
@Injectable()
export class TracingInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!isTracingEnabled()) return next.handle();

    const controller = ctx.getClass().name;
    const handler = ctx.getHandler().name;
    const req = ctx.switchToHttp().getRequest<Request>();
    const span = tracer.startSpan(`${controller}.${handler}`, {
      attributes: {
        [LAYER_ATTRIBUTE]: 'controller',
        'code.namespace': controller,
        'code.function': handler,
        'http.route': req.route?.path ?? req.path,
        'enduser.role': req.user?.role ?? 'anonim',
      },
    });

    // Nest, handle() içinde AsyncLocalStorage bağlamını korur: alt adımlar bu span'e bağlanır
    return context
      .with(trace.setSpan(context.active(), span), () => next.handle())
      .pipe(
        tap({
          next: (result) => summarize(span, result),
          error: (error) => {
            span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage(error) });
            span.end();
          },
          complete: () => span.end(),
        }),
      );
  }
}

function summarize(span: Span, result: unknown): void {
  if (Array.isArray(result)) {
    span.setAttribute('response.items', result.length);
  } else if (result && typeof result === 'object') {
    const data = (result as { data?: unknown }).data;
    if (Array.isArray(data)) span.setAttribute('response.items', data.length);
    span.setAttribute('response.fields', Object.keys(result).slice(0, 12).join(', '));
  }
}

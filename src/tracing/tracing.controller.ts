import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { Public } from '../auth/decorators';
import { ResourceNotFoundException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { getCodeIndex } from './code-index';
import { traceStore } from './trace-store';
import { buildTraceView, TraceView } from './trace-view';
import { isTracingEnabled } from './tracer';

/**
 * İstek akışı paneli için geliştirici endpoint'leri. Tracing kapalıyken trace dönmez.
 * Bir trace'i sadece o isteği yapan oturum görebilir.
 */
@ApiExcludeController()
@SkipThrottle() // Panel her istek için bir trace sorgusu atar: asıl istek sınırını tüketmemeli
@Controller('dev')
export class TracingController {
  @Public()
  @Get('tracing')
  status(): { enabled: boolean } {
    return { enabled: isTracingEnabled() };
  }

  @Get('traces/:traceId')
  find(@Param('traceId') traceId: string, @Req() req: Request): TraceView {
    const spans = isTracingEnabled() ? traceStore.get(traceId, req.sessionID) : null;
    const view = spans ? buildTraceView(spans, getCodeIndex()) : null;
    if (!view) throw new ResourceNotFoundException(ErrorCode.NOT_FOUND, 'Trace bulunamadı');
    return view;
  }
}

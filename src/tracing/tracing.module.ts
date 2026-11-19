import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TracingController } from './tracing.controller';
import { TracingInterceptor } from './tracing.interceptor';

/** İstek akışı (request tracing): controller span'leri ve panel endpoint'leri. */
@Module({
  controllers: [TracingController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: TracingInterceptor }],
})
export class TracingModule {}

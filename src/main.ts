import { ConsoleLogger, Logger, LogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { JsonLogger } from './common/logging/json-logger';
import { logFormat, NodeEnv } from './config/env.validation';
import { setupApp, setupSwagger } from './common/setup-app';
import { setupSession } from './common/setup-session';
import { initTracing } from './tracing/init-tracing';
import { traceMiddleware } from './tracing/trace.middleware';

async function bootstrap(): Promise<void> {
  // İstek akışı paneli (REQUEST_TRACING=true). Nest uygulaması (ve PrismaClient) oluşmadan ÖNCE
  // başlatılmalı: Prisma motoru SQL span'lerini sadece oluşturulduğu anda tracing açıksa üretir.
  // (.env dosyası AppModule import edilirken ConfigModule.forRoot tarafından zaten yüklenmiştir.)
  const tracing = process.env.REQUEST_TRACING === 'true';
  if (tracing) initTracing();

  // Açılış logları logger hazır olana kadar bekletilir, sonra seçilen biçimde yazılır
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService);
  const level = config.get<LogLevel>('LOG_LEVEL', 'log');
  const format = logFormat({
    NODE_ENV: config.get('NODE_ENV', NodeEnv.Development),
    LOG_FORMAT: config.get('LOG_FORMAT'),
  });
  if (format === 'json') {
    app.useLogger(new JsonLogger(level));
  } else {
    app.useLogger(new ConsoleLogger({ logLevels: levelsFrom(level) }));
  }

  // Oturum middleware'inden önce: oturumun Redis'ten okunması da akışta görünür
  if (tracing) app.use(traceMiddleware);

  setupSession(app);
  setupApp(app);
  setupSwagger(app);

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`API hazır:     http://localhost:${port}/api/v1`);
  logger.log(`Swagger:       http://localhost:${port}/docs`);
}

/** "log" seçildiyse error, warn ve log; "debug" seçildiyse onlara ek olarak debug… */
function levelsFrom(min: LogLevel): LogLevel[] {
  const order: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];
  return order.slice(0, order.indexOf(min) + 1);
}

void bootstrap();

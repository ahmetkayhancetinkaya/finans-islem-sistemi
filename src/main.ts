import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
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

  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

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

void bootstrap();

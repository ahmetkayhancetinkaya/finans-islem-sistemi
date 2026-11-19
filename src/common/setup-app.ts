import { INestApplication, VersioningType } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { requestLoggingMiddleware } from './logging/request-logging.middleware';
import { TracingValidationPipe } from '../tracing/tracing-validation.pipe';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';

/**
 * Uygulamanın global ayarları. main.ts ve integration testleri aynı fonksiyonu
 * kullanır; böylece testler gerçek uygulamayla birebir aynı davranışı görür.
 */
export function setupApp(app: INestApplication): void {
  // Güvenlik başlıkları: X-Content-Type-Options, X-Frame-Options, Strict-Transport-Security,
  // Content-Security-Policy vb. X-Powered-By (Express sürüm bilgisi) kaldırılır.
  app.use(helmet());
  // Her isteğe kimlik (X-Request-Id) ve istek sonunda tek satırlık erişim logu
  app.use(requestLoggingMiddleware);

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new TracingValidationPipe({
      whitelist: true, // DTO'da tanımlı olmayan alanları at
      forbidNonWhitelisted: true, // ...ve bunları gönderen isteği reddet
      transform: true, // gelen veriyi DTO sınıfına/tiplere dönüştür
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}

/** OpenAPI dokümanını üretir; hem /docs sayfası hem de docs/openapi.json dışa aktarımı kullanır. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Finansal İşlem Yönetim Sistemi API')
    .setDescription(
      'Müşteri ve hesap yönetimi, para yükleme/çekme/transfer, işlem geçmişi ve raporlama servisleri. ' +
        'Tüm tutarlar string olarak taşınır ("150.75"). Hatalar standart bir gövdeyle döner: ' +
        '{ statusCode, code, message, details?, path, timestamp }.',
    )
    .setVersion('1.0')
    .addCookieAuth('fis.sid')
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(app: INestApplication): void {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs/openapi.json',
  });
}

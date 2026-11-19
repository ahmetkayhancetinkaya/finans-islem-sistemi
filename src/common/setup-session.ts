import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Express } from 'express';
import session from 'express-session';
import { REDIS_CLIENT, RedisClient } from '../redis/redis.constants';
import { RedisSessionStore } from '../redis/redis-session.store';

export const SESSION_COOKIE_NAME = 'fis.sid';

/**
 * Oturum (session) altyapısı: oturum verisi Redis'te, tarayıcıda sadece imzalı bir
 * oturum kimliği çerezi.
 *
 *  - httpOnly: JavaScript çerezi okuyamaz (XSS ile oturum çalınamaz).
 *  - sameSite=lax: başka sitelerden gelen POST isteklerine çerez eklenmez (CSRF'e karşı).
 *  - secure: HTTPS arkasında açılır (COOKIE_SECURE=true).
 *  - rolling: her istekte süre yenilenir; SESSION_TTL_MINUTES boyunca işlem yapılmazsa oturum düşer.
 *  - saveUninitialized=false: giriş yapmamış ziyaretçiye çerez/oturum oluşturulmaz.
 *
 * Veritabanı olmadan koşan validasyon testleri bu fonksiyonu çağırmaz; uygulama ve
 * gerçek veritabanı testleri çağırır.
 */
export function setupSession(app: INestApplication): void {
  const config = app.get(ConfigService);
  const client = app.get<RedisClient>(REDIS_CLIENT);
  const ttlMinutes = config.get<number>('SESSION_TTL_MINUTES', 30);

  // nginx gibi bir ters vekil (reverse proxy) arkasında gerçek istemci IP'sini ve protokolü
  // (https) görmek için X-Forwarded-* başlıklarına güvenilir; ama sadece özel ağdaki (Docker ağı,
  // localhost) vekillerden gelirse. İnternetten doğrudan API'ye gelen biri bu başlığı uydurup
  // istek sınırını (IP başına) atlatamaz.
  (app.getHttpAdapter().getInstance() as Express).set(
    'trust proxy',
    'loopback, linklocal, uniquelocal',
  );

  app.use(
    session({
      name: SESSION_COOKIE_NAME,
      secret: config.getOrThrow<string>('SESSION_SECRET'),
      store: new RedisSessionStore(client, ttlMinutes * 60),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.get<boolean>('COOKIE_SECURE', false),
        maxAge: ttlMinutes * 60 * 1000,
        path: '/',
      },
    }),
  );
}

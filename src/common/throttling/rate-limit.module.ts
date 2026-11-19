import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { NodeEnv, rateLimitPerMinute } from '../../config/env.validation';
import { REDIS_CLIENT, RedisClient } from '../../redis/redis.constants';
import { RedisThrottlerStorage } from './redis-throttler.storage';

/**
 * Genel istek sınırı (rate limiting): IP başına dakikada RATE_LIMIT_PER_MINUTE istek, aşılırsa
 * 429 TOO_MANY_REQUESTS. Giriş denemelerindeki e-posta bazlı sınırdan (LoginThrottleService)
 * ayrıdır: bu, tüm uç noktaları kaba kuvvet ve aşırı yüke karşı korur.
 * RATE_LIMIT_PER_MINUTE=0 iken kapalıdır (testlerde varsayılan).
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, REDIS_CLIENT],
      useFactory: (config: ConfigService, redis: RedisClient) => {
        const limit = rateLimitPerMinute({
          NODE_ENV: config.get('NODE_ENV', NodeEnv.Development),
          RATE_LIMIT_PER_MINUTE: config.get<number>('RATE_LIMIT_PER_MINUTE'),
        });
        return {
          // "default" adı: yanıt başlıkları standart adlarla gelir (Retry-After, X-RateLimit-*)
          throttlers: [{ name: 'default', ttl: 60_000, limit: Math.max(limit, 1) }],
          storage: new RedisThrottlerStorage(redis),
          skipIf: () => limit === 0,
          errorMessage: 'Çok fazla istek gönderildi, lütfen biraz sonra tekrar deneyin',
        };
      },
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}

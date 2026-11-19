import { ThrottlerStorage } from '@nestjs/throttler';
import type { RedisClient } from '../../redis/redis.constants';

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/**
 * Genel istek sınırının sayaçları Redis'te: API birden fazla kopya halinde çalışsa bile tüm
 * kopyalar aynı sayacı görür (bellekte tutulsaydı her kopya ayrı sayardı ve sınır kopya sayısıyla
 * çarpılırdı). Sabit pencere (fixed window): ilk istekte sayaç ttl süresiyle başlar.
 */
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(
    private readonly redis: RedisClient,
    private readonly prefix = 'ratelimit:',
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const hitsKey = `${this.prefix}${throttlerName}:${key}`;
    const blockKey = `${hitsKey}:blocked`;

    const blockedFor = await this.redis.pTTL(blockKey);
    if (blockedFor > 0) {
      return {
        totalHits: limit + 1,
        timeToExpire: blockedFor,
        isBlocked: true,
        timeToBlockExpire: blockedFor,
      };
    }

    // Tek gidişte: sayacı artır, ilk istekse süresini başlat, kalan süreyi oku
    const [hits, , pttl] = (await this.redis
      .multi()
      .incr(hitsKey)
      .pExpire(hitsKey, ttl, 'NX')
      .pTTL(hitsKey)
      .exec()) as unknown as [number, unknown, number];

    const totalHits = Number(hits);
    const timeToExpire = Math.max(Number(pttl), 0);
    if (totalHits > limit) {
      const block = blockDuration > 0 ? blockDuration : timeToExpire;
      await this.redis.set(blockKey, '1', { PX: Math.max(block, 1) });
      return { totalHits, timeToExpire, isBlocked: true, timeToBlockExpire: block };
    }
    return { totalHits, timeToExpire, isBlocked: false, timeToBlockExpire: 0 };
  }
}

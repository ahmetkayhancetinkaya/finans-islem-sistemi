import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { BusinessException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { REDIS_CLIENT, RedisClient } from '../redis/redis.constants';

export const MAX_FAILED_ATTEMPTS = 5;

/** auth:fail -> e-posta başına giriş denemeleri, auth:invite -> IP başına davet kodu denemeleri */
export type ThrottleScope = 'auth:fail' | 'auth:invite';
export const LOCK_SECONDS = 15 * 60;

/**
 * Kaba kuvvet (brute-force) koruması: bir e-posta için 15 dakika içinde 5 başarısız
 * giriş olursa, ilk başarısız denemeden itibaren 15 dakika boyunca giriş engellenir.
 *
 * Sayaç Redis'te tutulur (`auth:fail:<e-posta>`): birden fazla API kopyası çalışsa bile
 * hepsi aynı sayacı görür ve süre dolunca Redis kaydı kendiliğinden siler.
 * Kayıtlı olmayan e-postalar da sayılır; aksi halde kilitlenme davranışından hangi
 * e-postaların kayıtlı olduğu anlaşılabilirdi.
 */
@Traced()
@Injectable()
export class LoginThrottleService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClient) {}

  async assertNotLocked(id: string, scope: ThrottleScope = 'auth:fail'): Promise<void> {
    const key = this.key(id, scope);
    const attempts = Number((await this.redis.get(key)) ?? 0);
    if (attempts < MAX_FAILED_ATTEMPTS) return;

    const ttl = await this.redis.ttl(key);
    throw new BusinessException(
      ErrorCode.TOO_MANY_LOGIN_ATTEMPTS,
      'Çok fazla başarısız giriş denemesi. Lütfen daha sonra tekrar deneyin.',
      HttpStatus.TOO_MANY_REQUESTS,
      { retryAfterSeconds: ttl > 0 ? ttl : LOCK_SECONDS },
    );
  }

  /** Başarısız denemeyi sayar. Süre ilk denemede başlar, sonraki denemeler süreyi uzatmaz. */
  async registerFailure(id: string, scope: ThrottleScope = 'auth:fail'): Promise<number> {
    const key = this.key(id, scope);
    const [count] = await this.redis.multi().incr(key).expire(key, LOCK_SECONDS, 'NX').exec();
    return Number(count);
  }

  async reset(id: string, scope: ThrottleScope = 'auth:fail'): Promise<void> {
    await this.redis.del(this.key(id, scope));
  }

  private key(id: string, scope: ThrottleScope): string {
    return `${scope}:${id}`;
  }
}

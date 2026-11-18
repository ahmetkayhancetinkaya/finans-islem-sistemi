import { ErrorCode } from '../common/exceptions/error-codes';
import { RedisClient } from '../redis/redis.constants';
import { LOCK_SECONDS, LoginThrottleService, MAX_FAILED_ATTEMPTS } from './login-throttle.service';

describe('LoginThrottleService', () => {
  let redis: {
    get: jest.Mock;
    ttl: jest.Mock;
    del: jest.Mock;
    multi: jest.Mock;
    chain: { incr: jest.Mock; expire: jest.Mock; exec: jest.Mock };
  };
  let service: LoginThrottleService;

  beforeEach(() => {
    const chain = {
      incr: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([3, 0]),
    };
    redis = {
      get: jest.fn().mockResolvedValue(null),
      ttl: jest.fn().mockResolvedValue(600),
      del: jest.fn().mockResolvedValue(1),
      multi: jest.fn(() => chain),
      chain,
    };
    service = new LoginThrottleService(redis as unknown as RedisClient);
  });

  it('sınırın altındaysa girişe izin verir', async () => {
    redis.get.mockResolvedValue(String(MAX_FAILED_ATTEMPTS - 1));
    await expect(service.assertNotLocked('a@x.com')).resolves.toBeUndefined();
  });

  it('sınıra ulaşınca 429 ve kalan süreyi döner', async () => {
    redis.get.mockResolvedValue(String(MAX_FAILED_ATTEMPTS));

    const error = await service.assertNotLocked('a@x.com').catch((e) => e);

    expect(error.code).toBe(ErrorCode.TOO_MANY_LOGIN_ATTEMPTS);
    expect(error.getStatus()).toBe(429);
    expect(error.details).toEqual({ retryAfterSeconds: 600 });
    expect(redis.get).toHaveBeenCalledWith('auth:fail:a@x.com');
  });

  it('başarısız denemeyi atomik sayar; süre sadece ilk denemede başlar (NX)', async () => {
    const count = await service.registerFailure('a@x.com');

    expect(count).toBe(3);
    expect(redis.chain.incr).toHaveBeenCalledWith('auth:fail:a@x.com');
    expect(redis.chain.expire).toHaveBeenCalledWith('auth:fail:a@x.com', LOCK_SECONDS, 'NX');
  });

  it('başarılı girişte sayacı sıfırlar', async () => {
    await service.reset('a@x.com');
    expect(redis.del).toHaveBeenCalledWith('auth:fail:a@x.com');
  });
});

import { createClient } from 'redis';

/** Redis istemcisinin dependency injection anahtarı. */
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

/**
 * Uygulamanın Redis istemcisini oluşturur. Bağlantı koparsa kademeli bekleme süreleriyle
 * (en fazla 3 sn) yeniden bağlanmayı dener.
 */
export function createRedisClient(url: string) {
  return createClient({
    url,
    socket: { reconnectStrategy: (retries: number) => Math.min(retries * 100, 3_000) },
  });
}

export type RedisClient = ReturnType<typeof createRedisClient>;

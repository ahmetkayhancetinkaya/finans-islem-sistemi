import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRedisClient, REDIS_CLIENT, RedisClient } from './redis.constants';

const logger = new Logger('Redis');

/** Uygulama kapanırken Redis bağlantısını düzgünce kapatır. */
class RedisShutdown implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClient) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.client.isOpen) await this.client.quit();
  }
}

/**
 * Redis bağlantısı. Uygulama açılırken bağlanır; Redis'e ulaşılamazsa uygulama başlamaz
 * (oturumlar olmadan giriş yapılamayacağı için fail-fast). Bağlantı sonradan koparsa
 * istemci otomatik olarak yeniden bağlanmayı dener.
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<RedisClient> => {
        const client = createRedisClient(config.getOrThrow<string>('REDIS_URL'));
        client.on('error', (err: Error) => logger.error(`Redis hatası: ${err.message}`));
        await client.connect();
        return client;
      },
    },
    RedisShutdown,
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule {}

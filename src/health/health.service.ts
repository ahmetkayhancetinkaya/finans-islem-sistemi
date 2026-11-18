import { Inject, Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT, RedisClient } from '../redis/redis.constants';

export type DependencyStatus = 'up' | 'down';

export interface HealthReport {
  status: 'ok' | 'error';
  checks: { database: DependencyStatus; redis: DependencyStatus };
  timestamp: string;
}

/** Bir bağımlılık bu süre içinde cevap vermezse "down" sayılır; health isteği asılı kalmaz. */
const CHECK_TIMEOUT_MS = 2_000;

@Traced()
@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
  ) {}

  /**
   * Uygulamanın gerçekten iş görebilir durumda olup olmadığını kontrol eder.
   * Sadece "süreç ayakta" demek yetmez: veritabanı veya Redis'e ulaşılamıyorsa
   * Docker ve yük dengeleyiciler bu kopyayı sağlıksız saymalı.
   */
  async check(): Promise<HealthReport> {
    const [database, redis] = await Promise.all([
      this.probe(() => this.prisma.$queryRaw`SELECT 1`),
      this.probe(() => this.redis.ping()),
    ]);

    return {
      status: database === 'up' && redis === 'up' ? 'ok' : 'error',
      checks: { database, redis },
      timestamp: new Date().toISOString(),
    };
  }

  private async probe(fn: () => Promise<unknown>): Promise<DependencyStatus> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS);
    });
    try {
      await Promise.race([fn(), timeout]);
      return 'up';
    } catch {
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}

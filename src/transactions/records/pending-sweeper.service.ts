import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TransactionStatus } from '@prisma/client';
import { ErrorCode } from '../../common/exceptions/error-codes';
import { NodeEnv } from '../../config/env.validation';
import { PrismaService } from '../../prisma/prisma.service';

/** Bu süreden eski PENDING işlem artık sonuçlanamaz (DB transaction süre sınırı 15 sn'dir) */
export const PENDING_TIMEOUT_MS = 2 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

/**
 * Takılı kalan PENDING işlemleri kapatır.
 *
 * İşlem önce PENDING kaydedilir, sonra ayrı bir veritabanı transaction'ında sonuçlanır. Uygulama
 * tam bu arada çökerse (ör. konteyner yeniden başlarsa) kayıt PENDING kalır. Para hareketi
 * transaction içinde olduğu için geri alınmıştır; sadece durum güncellenmemiştir.
 *
 * Bu görev dakikada bir, PENDING_TIMEOUT_MS'den eski PENDING işlemleri FAILED
 * (PROCESSING_TIMEOUT) yapar. Güvenlidir:
 *  - Tek bir UPDATE ... WHERE status = 'PENDING' sorgusudur: birden fazla API kopyası aynı anda
 *    çalıştırsa da her kayıt bir kez kapanır.
 *  - Hâlâ süren bir transaction olsaydı (olamaz, süre sınırı 15 sn), SUCCESS'e geçişini
 *    veritabanı trigger'ı reddederdi (sadece PENDING'den çıkılabilir) ve bakiye değişiklikleri
 *    geri alınırdı: para ve kayıt yine tutarlı kalır.
 */
@Injectable()
export class PendingSweeperService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PendingSweeperService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    // Testler görevi doğrudan sweep() ile çağırır; arka planda zamanlayıcı çalışmaz
    if (this.config.get('NODE_ENV') === NodeEnv.Test) return;
    this.timer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Kapatılan işlem sayısını döner. */
  async sweep(now = new Date()): Promise<number> {
    try {
      const { count } = await this.prisma.transaction.updateMany({
        where: {
          status: TransactionStatus.PENDING,
          createdAt: { lt: new Date(now.getTime() - PENDING_TIMEOUT_MS) },
        },
        data: {
          status: TransactionStatus.FAILED,
          failureCode: ErrorCode.PROCESSING_TIMEOUT,
          failureReason: 'İşlem zamanında sonuçlanmadı, para hareketi yapılmadı',
          completedAt: now,
        },
      });
      if (count > 0) this.logger.warn({ msg: 'stale_pending_closed', count });
      return count;
    } catch (error) {
      this.logger.error({ msg: 'pending_sweep_error' }, (error as Error).stack);
      return 0;
    }
  }
}

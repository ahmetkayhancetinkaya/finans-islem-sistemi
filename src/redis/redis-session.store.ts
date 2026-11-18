import { SessionData, Store } from 'express-session';
import { withSpan } from '../tracing/tracer';
import { RedisClient } from './redis.constants';

type Callback<T = void> = (err?: unknown, value?: T) => void;

/**
 * express-session için Redis oturum deposu.
 *
 * Her oturum Redis'te `sess:<oturum-id>` anahtarında JSON olarak tutulur ve bir süre sonu
 * (TTL) taşır. Kullanıcı işlem yaptıkça süre yenilenir (touch); süre dolunca Redis kaydı
 * kendiliğinden siler. Çıkışta kayıt anında silinir, yani oturum sunucu tarafında iptal edilir.
 *
 * Hazır paket (connect-redis) yerine yazıldı: güncel sürümü sadece ESM olarak yayımlanıyor,
 * ihtiyacımız ise dört basit Redis komutundan ibaret.
 */
export class RedisSessionStore extends Store {
  constructor(
    private readonly client: RedisClient,
    private readonly ttlSeconds: number,
    private readonly prefix = 'sess:',
  ) {
    super();
  }

  get(sid: string, callback: Callback<SessionData | null>): void {
    this.run(callback, 'GET', sid, async () => {
      const raw = await this.client.get(this.key(sid));
      return raw ? (JSON.parse(raw) as SessionData) : null;
    });
  }

  set(sid: string, session: SessionData, callback?: Callback): void {
    this.run(callback, 'SET', sid, async () => {
      await this.client.set(this.key(sid), JSON.stringify(session), { EX: this.ttlSeconds });
    });
  }

  destroy(sid: string, callback?: Callback): void {
    this.run(callback, 'DEL', sid, async () => {
      await this.client.del(this.key(sid));
    });
  }

  /** Oturum verisi değişmese bile kullanıcı aktifse süresini uzatır. */
  touch(sid: string, _session: SessionData, callback?: Callback): void {
    this.run(callback, 'EXPIRE', sid, async () => {
      await this.client.expire(this.key(sid), this.ttlSeconds);
    });
  }

  private key(sid: string): string {
    return `${this.prefix}${sid}`;
  }

  /** Her Redis komutu istek akışı panelinde bir adım olarak görünür (oturum kimliği kısaltılır). */
  private run<T>(
    callback: Callback<T> | undefined,
    command: string,
    sid: string,
    task: () => Promise<T>,
  ): void {
    const key = `${this.prefix}${sid.slice(0, 6)}…`;
    withSpan(
      `Redis ${command} ${key}`,
      'redis',
      { 'db.system': 'redis', 'db.operation': command },
      task,
    ).then(
      (value) => callback?.(undefined, value),
      (err: unknown) => callback?.(err),
    );
  }
}

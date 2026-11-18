import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

const POSTGRES_URL = /^postgres(ql)?:\/\/.+/;
const REDIS_URL = /^rediss?:\/\/.+/;

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/** Test ortamı dışında zorunlu alanlar için: testte sadece verilmişse doğrulanır. */
const requiredOutsideTests = (env: EnvironmentVariables, value: unknown) =>
  env.NODE_ENV !== NodeEnv.Test || value !== undefined;

/**
 * Uygulamanın ihtiyaç duyduğu ortam değişkenleri.
 * Eksik veya hatalı bir değer varsa uygulama hiç ayağa kalkmaz (fail-fast).
 * (Unit/validasyon testleri veritabanı ve Redis kullanmadığı için orada bağlantılar opsiyoneldir.)
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @ValidateIf((env: EnvironmentVariables) => requiredOutsideTests(env, env.DATABASE_URL))
  @Matches(POSTGRES_URL, {
    message: 'DATABASE_URL postgresql:// ile başlayan bir bağlantı adresi olmalı',
  })
  DATABASE_URL?: string;

  /** Oturumların tutulduğu Redis, örn. redis://:sifre@localhost:6379/0 */
  @ValidateIf((env: EnvironmentVariables) => requiredOutsideTests(env, env.REDIS_URL))
  @Matches(REDIS_URL, { message: 'REDIS_URL redis:// ile başlayan bir bağlantı adresi olmalı' })
  REDIS_URL?: string;

  /** Oturum çerezini imzalayan gizli anahtar. Tahmin edilemez ve en az 32 karakter olmalı. */
  @ValidateIf((env: EnvironmentVariables) => requiredOutsideTests(env, env.SESSION_SECRET))
  @MinLength(32, { message: 'SESSION_SECRET en az 32 karakter olmalı' })
  SESSION_SECRET?: string;

  /** İşlem yapılmazsa oturumun düşeceği süre (dakika). Her istekte süre yenilenir. */
  @IsInt()
  @Min(1)
  @Max(24 * 60)
  SESSION_TTL_MINUTES: number = 30;

  /**
   * Çalışan kaydı için bankanın verdiği davet kodu. Tanımlı değilse çalışanlar kendi
   * kendine kayıt olamaz. Tahmin edilemez ve en az 12 karakter olmalı.
   */
  // docker compose'da boş bırakılan değişken "" olarak gelir: tanımsız sayılır (kayıt kapalı)
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsOptional()
  @MinLength(12, { message: 'EMPLOYEE_INVITE_CODE en az 12 karakter olmalı' })
  EMPLOYEE_INVITE_CODE?: string;

  /**
   * true: çerez sadece HTTPS üzerinden gönderilir. Sunucuda HTTPS arkasında true olmalı;
   * yerelde (http://localhost) false bırakılır, yoksa tarayıcı çerezi kaydetmez.
   */
  // Ham değere (obj) bakılır: enableImplicitConversion "false" metnini önce boolean'a çevirir
  // ve boş olmayan her metin true sayıldığı için sonuç yanlışlıkla true olurdu.
  @Transform(({ obj }) => obj.COOKIE_SECURE === true || obj.COOKIE_SECURE === 'true')
  @IsBoolean()
  COOKIE_SECURE: boolean = false;

  /**
   * İstek akışı paneli: her isteğin guard, validasyon, controller, servis, Redis ve SQL adımları
   * OpenTelemetry ile toplanır ve sadece isteği yapan oturuma gösterilir. Demo/geliştirme içindir.
   */
  @Transform(({ obj }) => obj.REQUEST_TRACING === true || obj.REQUEST_TRACING === 'true')
  @IsBoolean()
  REQUEST_TRACING: boolean = false;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });

  if (errors.length > 0) {
    const details = errors
      .map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Geçersiz ortam değişkenleri -> ${details}`);
  }
  return validated;
}

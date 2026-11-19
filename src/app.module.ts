import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccountsModule } from './accounts/accounts.module';
import { AuthModule } from './auth/auth.module';
import { CustomersModule } from './customers/customers.module';
import { RateLimitModule } from './common/throttling/rate-limit.module';
import { validateEnv } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { ReportsModule } from './reports/reports.module';
import { TracingModule } from './tracing/tracing.module';
import { TransactionsModule } from './transactions/transactions.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    PrismaModule,
    RedisModule,
    HealthModule,
    // Global guard sırası modül sırasıdır: istek sınırı oturum kontrolünden ÖNCE çalışmalı,
    // yoksa oturumsuz (401 alan) istek seli sınıra hiç takılmaz
    RateLimitModule,
    AuthModule,
    CustomersModule,
    AccountsModule,
    TransactionsModule,
    ReportsModule,
    TracingModule,
  ],
})
export class AppModule {}

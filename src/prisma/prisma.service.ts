import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Prisma istemcisini NestJS'in dependency injection sistemine bağlar.
 * Bağlantı ilk sorguda otomatik (lazy) açılır; uygulama kapanırken düzgünce kapatılır.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

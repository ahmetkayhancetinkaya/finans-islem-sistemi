import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Response } from 'express';
import { Public } from '../auth/decorators';
import { HealthReport, HealthService } from './health.service';

const EXAMPLE: HealthReport = {
  status: 'ok',
  checks: { database: 'up', redis: 'up' },
  timestamp: '2026-01-01T00:00:00.000Z',
};

@ApiTags('Health')
@Public()
@SkipThrottle() // Docker healthcheck birkaç saniyede bir çağırır: istek sınırına takılmamalı
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /** Veritabanı ve Redis bağlantısını kontrol eder (Docker healthcheck bunu kullanır). */
  @Get()
  @ApiOkResponse({ description: 'Tüm bağımlılıklar çalışıyor', schema: { example: EXAMPLE } })
  @ApiServiceUnavailableResponse({
    description: 'En az bir bağımlılığa ulaşılamıyor',
    schema: { example: { ...EXAMPLE, status: 'error', checks: { database: 'up', redis: 'down' } } },
  })
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthReport> {
    const report = await this.healthService.check();
    if (report.status !== 'ok') res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return report;
  }
}

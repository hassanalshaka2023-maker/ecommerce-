import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { hostname } from 'node:os';
import { DataSource } from 'typeorm';

export const instanceId = process.env.INSTANCE_ID ?? hostname();

@Controller('health')
export class HealthController {
  constructor(private readonly db: DataSource) {}

  @Get('live')
  live() {
    return { status: 'ok', instanceId };
  }

  @Get('ready')
  async ready() {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ready', instanceId };
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
  }
}

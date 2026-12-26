import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      ok: true,
      service: 'shiori-api',
      revision: process.env.APP_REVISION?.slice(0, 12),
    };
  }
}

import { forwardRef, Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
// import { RadiationData } from './schemas/radiation.schema';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';

@Module({
  imports: [forwardRef(() => AppModule), DbModule],
  controllers: [HealthController],
  providers: [HealthService],
  exports: [HealthService],
})
export class HealthModule { }

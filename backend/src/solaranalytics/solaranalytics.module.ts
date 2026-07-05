import { Module, forwardRef } from '@nestjs/common';
import { SolarAnalyticsService } from './solaranalytics.service';
import { SolarAnalyticsController } from './solaranalytics.controller';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';


@Module({
  imports: [forwardRef(() => AppModule), DbModule],
  providers: [SolarAnalyticsService],
  controllers: [SolarAnalyticsController],
  exports: [SolarAnalyticsService],
})
export class SolaranalyticsModule { }

import { forwardRef, Module } from '@nestjs/common';
import { PowerService } from './poweranalytics.service';
import { PowerController } from './poweranalytics.controller';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';

@Module({
  imports: [forwardRef(() => AppModule), DbModule],
  providers: [PowerService],
  controllers: [PowerController],
  exports: [PowerService],
})
export class PoweranalyticsModule { }

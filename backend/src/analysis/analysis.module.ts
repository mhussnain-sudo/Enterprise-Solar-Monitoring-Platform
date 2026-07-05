import { forwardRef, Module } from '@nestjs/common';
import { AnalysisService } from './analysis.service';
import { AnalysisController } from './analysis.controller';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';

@Module({
  imports: [forwardRef(() => AppModule), DbModule],
  controllers: [AnalysisController],
  providers: [AnalysisService],
  exports: [AnalysisService],
})
export class AnalysisModule { }

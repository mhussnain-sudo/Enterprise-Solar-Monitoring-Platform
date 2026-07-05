/* eslint-disable @typescript-eslint/no-unused-vars */
import { forwardRef, Module } from '@nestjs/common';
import { SldService } from './sld.service';
import { SldController } from './sld.controller';
import { AppModule } from 'src/app.module';
import { DbModule } from 'src/db/db.module';

@Module({
  imports: [forwardRef(() => AppModule), DbModule],
  providers: [SldService],
  controllers: [SldController],
  exports: [SldService],
})
export class SldModule { }

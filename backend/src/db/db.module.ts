// filepath: src/db/db.module.ts
import { Module } from '@nestjs/common';
import { DbService } from './db.service';
import { ConfigModule } from '@nestjs/config'; // Import ConfigModule

@Module({
  imports: [ConfigModule], // Import ConfigModule
  providers: [DbService],
  exports: [DbService],
})
export class DbModule {}
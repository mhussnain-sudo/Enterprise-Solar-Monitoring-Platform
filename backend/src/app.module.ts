import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration from './config/config';
import { AppModule as AppFeatureModule } from './app/app.module'; // module for the general route
import { UsersModule } from './users/users.module';
import { PrivilegesModule } from './privileges/privileges.module';
import { RolesModule } from './roles/roles.module';
import { AuthModule } from './auth/auth.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { SldModule } from './sld/sld.module';
import { ProductionModule } from './production/production.module';
import { AnalysisModule } from './analysis/analysis.module';
import { SolaranalyticsModule } from './solaranalytics/solaranalytics.module';
import { HealthModule } from './health/health.module';
import { PoweranalyticsModule } from './poweranalytics/poweranalytics.module';
import { DbService } from './db/db.service';
import { DbModule } from './db/db.module';
import { PlantNameModule } from './plantname/plant.name.module';

import { GeneralDropdownModule } from './general-dropdown/general-dropdown.module';
import { KpisModule } from './kpis/kpis.module';
import { SolarfusionAlarmsModule } from './solarfusion-alarms/solarfusion-alarms.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [configuration],
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        uri: configService.get<string>('defaultmongoUri'),
        // 🔽 Connection Pool & Timeout Settings
        maxPoolSize: 10,
        minPoolSize: 5,
        maxIdleTimeMS: 60000,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
        connectTimeoutMS: 10000,
      }),
    }),
    AppFeatureModule,
    UsersModule,
    AnalysisModule,
    PrivilegesModule,
    RolesModule,
    AuthModule,
    DashboardModule,
    SldModule,
    ProductionModule,
    SolaranalyticsModule,
    HealthModule,
    PoweranalyticsModule,
    DbModule,
    PlantNameModule,

    GeneralDropdownModule,

    KpisModule,

    SolarfusionAlarmsModule,

  ],
  providers: [DbService],
  exports: [DbService],
})
export class AppModule {}

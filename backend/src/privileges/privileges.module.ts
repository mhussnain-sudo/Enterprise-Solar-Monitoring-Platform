import { Module, forwardRef } from '@nestjs/common'; // ✅ Add forwardRef
import { MongooseModule } from '@nestjs/mongoose';
import { PrivilegesController } from './privileges.controller';
import { Privilege, PrivilegeSchema } from './schemas/privilege.schema';
import { PrivilegesService } from './privileges.service';
import { RolesModule } from '../roles/roles.module';

@Module( {
  imports: [
    MongooseModule.forFeature( [
      { name: Privilege.name, schema: PrivilegeSchema }
    ] ),
    forwardRef( () => RolesModule ), // ✅ Wrap in forwardRef here too!
  ],
  controllers: [ PrivilegesController ],
  providers: [ PrivilegesService ],
  exports: [ PrivilegesService, MongooseModule ]
} )
export class PrivilegesModule { }
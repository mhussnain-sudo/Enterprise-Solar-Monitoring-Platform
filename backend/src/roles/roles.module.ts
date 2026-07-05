import { Module, forwardRef } from '@nestjs/common'; // ✅ Add forwardRef
import { MongooseModule } from '@nestjs/mongoose';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { Role, RoleSchema } from './schemas/role.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { PrivilegesModule } from '../privileges/privileges.module';

@Module( {
  imports: [
    MongooseModule.forFeature( [
      { name: Role.name, schema: RoleSchema },
      { name: User.name, schema: UserSchema }
    ] ),
    forwardRef( () => PrivilegesModule ), // ✅ Wrap in forwardRef here
  ],
  controllers: [ RolesController ],
  providers: [ RolesService ],
  exports: [ MongooseModule, RolesService ],
} )
export class RolesModule { }
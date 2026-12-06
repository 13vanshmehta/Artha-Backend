import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GroupAuthorizationService } from './group-authorization.service';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { GuestReconciliationService } from './guest-reconciliation.service';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [GroupsController, InvitationsController],
  providers: [
    GroupAuthorizationService,
    GroupsService,
    GuestReconciliationService,
    InvitationsService,
  ],
  exports: [
    GroupAuthorizationService,
    GroupsService,
    GuestReconciliationService,
  ],
})
export class GroupsModule {}

import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PaymentRequestsModule } from '../payment-requests/payment-requests.module';
import { PrismaModule } from '../prisma/prisma.module';
import { FriendInvitationsService } from './friend-invitations.service';
import { WhatsAppLinksController } from './whatsapp-links.controller';

@Module({
  imports: [PrismaModule, AuthModule, PaymentRequestsModule],
  controllers: [WhatsAppLinksController],
  providers: [FriendInvitationsService],
  exports: [FriendInvitationsService],
})
export class WhatsAppLinksModule {}

import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SocialModule } from '../social/social.module';
import { ChatMediaService } from './chat-media.service';
import { ChatSignal } from './chat-signal';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [AuthModule, SocialModule],
  controllers: [ChatController],
  providers: [ChatService, ChatMediaService, ChatSignal],
  exports: [ChatService],
})
export class ChatModule {}

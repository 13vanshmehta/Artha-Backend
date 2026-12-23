import { Global, Module } from '@nestjs/common';
import { ContactsController } from './contacts.controller';
import { SocialController } from './social.controller';
import { SocialService } from './social.service';

@Global()
@Module({
  controllers: [SocialController, ContactsController],
  providers: [SocialService],
  exports: [SocialService],
})
export class SocialModule {}

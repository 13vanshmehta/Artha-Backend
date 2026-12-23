import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import {
  PhoneVerificationController,
  TelegramCallbackController,
} from './phone-verification.controller';
import { PhoneVerificationService } from './phone-verification.service';
import { TelegramOidcProvider } from './telegram-oidc.provider';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [PhoneVerificationController, TelegramCallbackController],
  providers: [PhoneVerificationService, TelegramOidcProvider],
})
export class PhoneVerificationModule {}

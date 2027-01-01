import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GroupsModule } from '../groups/groups.module';
import { LedgerModule } from '../ledger/ledger.module';
import { ActivityNotificationsController } from './activity/activity-notifications.controller';
import { ActivityNotificationsService } from './activity/activity-notifications.service';
import { BalancesController } from './balances/balances.controller';
import { BalancesService } from './balances/balances.service';
import { PeopleBalancesService } from './balances/people-balances.service';
import { SharedExpensesController } from './expenses/shared-expenses.controller';
import { SharedExpensesService } from './expenses/shared-expenses.service';
import { ExtrasController } from './extras/extras.controller';
import { ExtrasService } from './extras/extras.service';
import { CollaborativeLedgerService } from './ledger/collaborative-ledger.service';
import { PetIntegrationController } from './pet/pet-integration.controller';
import { PetIntegrationService } from './pet/pet-integration.service';
import { PersonalSyncController } from './pet/personal-sync.controller';
import { PersonalSyncService } from './pet/personal-sync.service';
import { RecurringExpensesController } from './recurring/recurring-expenses.controller';
import { RecurringExpensesService } from './recurring/recurring-expenses.service';
import { SettlementsController } from './settlements/settlements.controller';
import { SettlementsService } from './settlements/settlements.service';
import { SmartSettleController } from './smart-settle/smart-settle.controller';
import { SmartSettleService } from './smart-settle/smart-settle.service';

@Module({
  imports: [AuthModule, GroupsModule, LedgerModule],
  controllers: [
    SharedExpensesController,
    BalancesController,
    SettlementsController,
    ActivityNotificationsController,
    PetIntegrationController,
    PersonalSyncController,
    RecurringExpensesController,
    ExtrasController,
    SmartSettleController,
  ],
  providers: [
    CollaborativeLedgerService,
    SharedExpensesService,
    BalancesService,
    PeopleBalancesService,
    SettlementsService,
    ActivityNotificationsService,
    PetIntegrationService,
    PersonalSyncService,
    RecurringExpensesService,
    ExtrasService,
    SmartSettleService,
  ],
  exports: [PeopleBalancesService, SmartSettleService,
    CollaborativeLedgerService,
    SharedExpensesService,
    BalancesService,
    SettlementsService,
    PersonalSyncService,
  ],
})
export class CollaborativeModule {}

import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { AccountsController, CustomerAccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';

@Module({
  imports: [CustomersModule],
  controllers: [AccountsController, CustomerAccountsController],
  providers: [AccountsService],
  exports: [AccountsService],
})
export class AccountsModule {}

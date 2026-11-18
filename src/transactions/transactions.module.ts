import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AccountTransactionsController } from './history/account-transactions.controller';
import { TransactionHistoryService } from './history/transaction-history.service';
import { TransactionListService } from './list/transaction-list.service';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [AccountsModule],
  controllers: [TransactionsController, AccountTransactionsController],
  providers: [TransactionsService, TransactionHistoryService, TransactionListService],
  exports: [TransactionsService],
})
export class TransactionsModule {}

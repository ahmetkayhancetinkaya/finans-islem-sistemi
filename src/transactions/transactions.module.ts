import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { BatchTransferService } from './batch/batch-transfer.service';
import { AccountTransactionsController } from './history/account-transactions.controller';
import { TransactionHistoryService } from './history/transaction-history.service';
import { TransactionListService } from './list/transaction-list.service';
import { TransactionsController } from './transactions.controller';
import { IdempotencyService } from './idempotency/idempotency.service';
import { MoneyMovementService } from './movement/money-movement.service';
import { PendingSweeperService } from './records/pending-sweeper.service';
import { TransactionRecordService } from './records/transaction-record.service';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [AccountsModule],
  controllers: [TransactionsController, AccountTransactionsController],
  providers: [
    TransactionsService,
    IdempotencyService,
    MoneyMovementService,
    TransactionRecordService,
    PendingSweeperService,
    BatchTransferService,
    TransactionHistoryService,
    TransactionListService,
  ],
  exports: [TransactionsService],
})
export class TransactionsModule {}

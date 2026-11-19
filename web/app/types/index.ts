import type { components } from './api';

/** Backend'in OpenAPI şemasından otomatik üretilen tipler (npm run api:types). */
type Schemas = components['schemas'];

export type Me = Schemas['MeResponseDto'];
export type Role = Me['role'];
export type Customer = Schemas['CustomerResponseDto'];
export type Account = Schemas['AccountResponseDto'];
export type AccountLookup = Schemas['AccountLookupDto'];
export type Transaction = Schemas['TransactionResponseDto'];
export type TransactionListItem = Schemas['TransactionListItemDto'];
export type AccountTransaction = Schemas['AccountTransactionDto'];
export type AccountParty = Schemas['AccountPartyDto'];
export type SummaryReport = Schemas['SummaryReportDto'];
export type TransactionStats = Schemas['TransactionStatsDto'];
export type PeriodicReport = Schemas['PeriodicReportDto'];
export type AccountReport = Schemas['AccountReportDto'];
export type TransactionType = Transaction['type'];
export type TransactionStatus = Transaction['status'];
export type Currency = Account['currency'];

export interface Paginated<T> {
  data: T[];
  meta: Schemas['PageMetaDto'];
}

/** Backend'in tüm hata cevaplarının ortak şekli. */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: Record<string, unknown> | string[];
}

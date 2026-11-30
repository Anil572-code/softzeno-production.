import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const LEDGER_ACCOUNT_TYPES = [
  'All',
  'Customer',
  'Supplier',
  'Staff',
  'Owner',
  'Other',
] as const;

const LEDGER_REGISTER_STATUSES = [
  'All',
  'Clear',
  'Due',
  'Overdue',
  'Blocked',
  'Archived',
  'Inactive',
] as const;

const LEDGER_REGISTER_SORTS = [
  'Highest Due',
  'Lowest Due',
  'Name A-Z',
  'Risk High-Low',
  'Due Date',
] as const;

const LEDGER_QUICK_FILTERS = [
  'all',
  'receivableDue',
  'supplierPayable',
  'todayPayment',
  'blocked',
] as const;

const LEDGER_TAX_REGISTRATIONS = [
  'All',
  'NONE',
  'PAN',
  'VAT',
] as const;

const LEDGER_BALANCE_STATES = [
  'All',
  'Debit',
  'Credit',
  'Zero',
] as const;

const LEDGER_AGING_BUCKETS = [
  'All',
  'Current',
  '1-30',
  '31-60',
  '61-90',
  '90+',
] as const;

export type LedgerRegisterAccountType =
  (typeof LEDGER_ACCOUNT_TYPES)[number];
export type LedgerRegisterStatus =
  (typeof LEDGER_REGISTER_STATUSES)[number];
export type LedgerRegisterSort = (typeof LEDGER_REGISTER_SORTS)[number];
export type LedgerQuickFilter = (typeof LEDGER_QUICK_FILTERS)[number];
export type LedgerTaxRegistrationFilter =
  (typeof LEDGER_TAX_REGISTRATIONS)[number];
export type LedgerBalanceState =
  (typeof LEDGER_BALANCE_STATES)[number];
export type LedgerAgingBucket =
  (typeof LEDGER_AGING_BUCKETS)[number];

export class LedgerAccountsRegisterQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  pageSize?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  take?: number;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;

  @IsOptional()
  @IsIn(LEDGER_ACCOUNT_TYPES)
  type?: LedgerRegisterAccountType;

  @IsOptional()
  @IsIn(LEDGER_REGISTER_STATUSES)
  status?: LedgerRegisterStatus;

  @IsOptional()
  @IsIn(LEDGER_REGISTER_SORTS)
  sort?: LedgerRegisterSort;

  @IsOptional()
  @IsIn(LEDGER_QUICK_FILTERS)
  quickFilter?: LedgerQuickFilter;

  @IsOptional()
  @IsIn(LEDGER_TAX_REGISTRATIONS)
  taxRegistration?: LedgerTaxRegistrationFilter;

  @IsOptional()
  @IsIn(LEDGER_BALANCE_STATES)
  balance?: LedgerBalanceState;

  @IsOptional()
  @IsIn(LEDGER_AGING_BUCKETS)
  aging?: LedgerAgingBucket;
}

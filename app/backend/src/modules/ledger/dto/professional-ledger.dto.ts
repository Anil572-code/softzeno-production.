import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export type ProfessionalLedgerIdentityType =
  | "CUSTOMER"
  | "SUPPLIER"
  | "WORKFORCE_EMPLOYEE";

export type ProfessionalLedgerOpenMode = "EXISTING" | "NEW";
export type ProfessionalLedgerOpenAccountType =
  | "CUSTOMER"
  | "WORKFORCE_EMPLOYEE"
  | "OTHER_EXTERNAL";

export type LedgerTaxRegistrationTypeValue = "NONE" | "PAN" | "VAT";
export type CustomerReceivablePartyKindValue = "INDIVIDUAL" | "COMPANY";

export type LedgerIdentityDirectoryQueryDto = {
  type?: ProfessionalLedgerIdentityType;
  search?: string;
  includeLinked?: string | boolean;
};

export type OpenProfessionalLedgerAccountDto = {
  mode?: ProfessionalLedgerOpenMode;
  accountType?: ProfessionalLedgerOpenAccountType;
  identityType?: ProfessionalLedgerIdentityType;
  sourceEntityId?: string;
  name?: string;
  phone?: string;
  email?: string;
  panOrVat?: string;
  address?: string;
  contactPerson?: string;
  taxRegistrationType?: LedgerTaxRegistrationTypeValue;
  customerReceivablePartyKind?: CustomerReceivablePartyKindValue;
  creditLimit?: number | string;
  creditDays?: number | string;
  notes?: string;
  reason?: string;
};

export type UpdateProfessionalLedgerProfileDto = {
  expectedAccountVersion?: number | string;
  expectedCanonicalVersion?: number | string;
  reason?: string;

  name?: string;
  phone?: string;
  email?: string;
  panOrVat?: string;
  taxRegistrationType?: LedgerTaxRegistrationTypeValue;
  customerReceivablePartyKind?: CustomerReceivablePartyKindValue;
  address?: string;
  contactPerson?: string;
  creditLimit?: number | string;
  creditDays?: number | string;
  notes?: string;
  status?: "Active" | "Inactive";
};

export class ProfessionalLedgerStatementQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  fiscalYear?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class ProfessionalLedgerOpenItemsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class ProfessionalLedgerActivityQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  action?: string;
}

const PAYABLE_DUE_STATES = [
  "All",
  "Current",
  "DueToday",
  "Overdue",
  "NoDueDate",
] as const;

const PAYABLE_AGING_BUCKETS = [
  "All",
  "Current",
  "1-30",
  "31-60",
  "61-90",
  "90+",
] as const;

const PAYABLE_HANDOFF_STATES = [
  "All",
  "READY",
  "ACCEPTED",
  "POSTED",
  "FAILED",
] as const;

const PAYABLE_SORTS = [
  "Due Date",
  "Oldest Bill",
  "Newest Bill",
  "Highest Amount",
  "Supplier A-Z",
] as const;

export type ProfessionalLedgerPayableDueState =
  (typeof PAYABLE_DUE_STATES)[number];
export type ProfessionalLedgerPayableAging =
  (typeof PAYABLE_AGING_BUCKETS)[number];
export type ProfessionalLedgerPayableHandoffState =
  (typeof PAYABLE_HANDOFF_STATES)[number];
export type ProfessionalLedgerPayableSort =
  (typeof PAYABLE_SORTS)[number];

export class ProfessionalLedgerPayablesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;

  @IsOptional()
  @IsIn(PAYABLE_DUE_STATES)
  dueState?: ProfessionalLedgerPayableDueState;

  @IsOptional()
  @IsIn(PAYABLE_AGING_BUCKETS)
  aging?: ProfessionalLedgerPayableAging;

  @IsOptional()
  @IsIn(PAYABLE_HANDOFF_STATES)
  handoffStatus?: ProfessionalLedgerPayableHandoffState;

  @IsOptional()
  @IsIn(PAYABLE_SORTS)
  sort?: ProfessionalLedgerPayableSort;
}

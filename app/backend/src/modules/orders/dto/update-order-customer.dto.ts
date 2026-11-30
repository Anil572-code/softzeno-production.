import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export const ORDER_CUSTOMER_CONTEXT_KINDS = [
  "WALK_IN",
  "MANUAL_GUEST",
  "MANUAL_COMPANY",
  "CRM_CUSTOMER",
  "LEDGER_CUSTOMER",
  "LEDGER_COMPANY",
] as const;

export type OrderCustomerContextKindInput =
  (typeof ORDER_CUSTOMER_CONTEXT_KINDS)[number];

export class UpdateOrderCustomerDto {
  @IsOptional()
  @IsString()
  customerId?: string | null;

  @IsOptional()
  @IsString()
  customerLedgerAccountId?: string | null;

  @IsOptional()
  @IsIn(ORDER_CUSTOMER_CONTEXT_KINDS)
  customerContextKind?: OrderCustomerContextKindInput;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  customerName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPanOrVat?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(220)
  customerAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

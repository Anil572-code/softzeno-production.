import { Allow, IsOptional, IsString, MaxLength } from "class-validator";
export type CashMovementDirectionInput =
  | "Cash In"
  | "Cash Out"
  | "CashIn"
  | "CashOut"
  | "CASH_IN"
  | "CASH_OUT";
export class CreateCashMovementDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  terminalId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  cashSessionId?: string;
  @IsOptional()
  @Allow()
  direction?: CashMovementDirectionInput;
  @IsOptional()
  @Allow()
  amount?: number | string;
  @IsOptional()
  @IsString()
  @MaxLength(180)
  reason?: string;
  @IsOptional()
  @IsString()
  @MaxLength(180)
  counterpartyName?: string;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNumber?: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  bankAccountId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;
}
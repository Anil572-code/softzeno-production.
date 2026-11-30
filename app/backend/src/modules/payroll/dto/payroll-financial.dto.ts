import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class LinkEmployeeFinancialAccountDto {
  @IsString() @MinLength(1) @MaxLength(160)
  ledgerAccountId!: string;

  @IsString() @MinLength(5) @MaxLength(500)
  reason!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  expectedVersion?: number;
}

export class UnlinkEmployeeFinancialAccountDto {
  @IsString() @MinLength(5) @MaxLength(500)
  reason!: string;

  @Type(() => Number) @IsInt() @Min(1)
  expectedVersion!: number;
}

export class CreatePayrollLedgerRecoveryDto {
  @IsString() @MinLength(1) @MaxLength(160)
  payrollRunEmployeeId!: string;

  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99)
  amount!: number;

  @IsDateString()
  postingDate!: string;

  @IsString() @MinLength(5) @MaxLength(500)
  reason!: string;

  @IsString() @MinLength(8) @MaxLength(120)
  idempotencyKey!: string;
}

export class ReversePayrollLedgerRecoveryDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsDateString()
  postingDate!: string;

  @IsString() @MinLength(5) @MaxLength(500)
  reason!: string;

  @IsString() @MinLength(8) @MaxLength(120)
  idempotencyKey!: string;
}

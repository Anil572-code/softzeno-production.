import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreatePrintAgentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  outletId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpdatePrintAgentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class PrintAgentActionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class PrintAgentHeartbeatDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  agentVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  machineName?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(180, { each: true })
  discoveredQueues?: string[];
}

export class CreateDiagnosticPrintJobDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  outletId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ClaimPrintJobsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  limit?: number;
}

export class PrintJobClaimDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  claimToken: string;
}

export class CompletePrintJobDto extends PrintJobClaimDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  actualPrinterId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  resultNote?: string;
}

export class FailPrintJobDto extends PrintJobClaimDto {
  @IsString()
  @IsIn(['SAFE_RETRY', 'AMBIGUOUS', 'PERMANENT'])
  disposition: 'SAFE_RETRY' | 'AMBIGUOUS' | 'PERMANENT';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  errorCode?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  errorMessage: string;
}

export class CreateTestPrintJobDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  outletId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  printerId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class PrintJobAdminActionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

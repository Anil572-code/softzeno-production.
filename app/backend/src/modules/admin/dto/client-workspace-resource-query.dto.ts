import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  OutletStatus,
  TerminalStatus,
  UserRole,
  UserStatus,
} from "@prisma/client";

class ClientWorkspacePaginationQueryDto {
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
}

export class ClientWorkspaceOutletsQueryDto extends ClientWorkspacePaginationQueryDto {
  @IsOptional()
  @IsEnum(OutletStatus)
  status?: OutletStatus;
}

export class ClientWorkspaceTerminalsQueryDto extends ClientWorkspacePaginationQueryDto {
  @IsOptional()
  @IsEnum(TerminalStatus)
  status?: TerminalStatus;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;
}

export class ClientWorkspaceUsersQueryDto extends ClientWorkspacePaginationQueryDto {
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

export class ClientWorkspaceAuditQueryDto extends ClientWorkspacePaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  action?: string;
}

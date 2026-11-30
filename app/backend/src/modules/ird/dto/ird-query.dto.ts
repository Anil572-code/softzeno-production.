import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export type IrdRangeMode =
  | "currentFiscalYear"
  | "previousFiscalYear"
  | "all"
  | "today"
  | "thisWeek"
  | "thisMonth"
  | "30days"
  | "custom";

export type IrdCorrectionKind =
  | "DIRECT_VOID"
  | "CREDIT_NOTE"
  | "SALES_RETURN";

export type IrdEvidenceReportFormat =
  | "CSV"
  | "JSON"
  | "XML"
  | "PDF"
  | "XLSX"
  | "PRINT";

export type IrdEvidenceReportRegister =
  | "TAX_INVOICES"
  | "CBMS_QUEUE"
  | "VOIDS_CORRECTIONS"
  | "FULL_FISCAL_EVIDENCE"
  | "ANNEX5_STANDARD_VIEW";

export type IrdEvidenceReportScope =
  | "SELECTED_OUTLET"
  | "BUSINESS_WIDE"
  | "LEGACY_UNASSIGNED";

export type IrdEvidenceDocumentStatus =
  | "ALL"
  | "FINALIZED"
  | "VOIDED";

export type IrdEvidenceCbmsStatus =
  | "ALL"
  | "PENDING"
  | "SUCCESS"
  | "MANUALLY_VERIFIED"
  | "FAILED"
  | "SKIPPED";

export type IrdCbmsBulkAction =
  | "mark-failed"
  | "retry"
  | "skip";

export type IrdCbmsEvidenceSource =
  | "IRD_PORTAL"
  | "IRD_RESPONSE"
  | "IRD_SUPPORT"
  | "OTHER";

export class IrdQueryDto {
  @IsOptional()
  @IsIn([
    "currentFiscalYear",
    "previousFiscalYear",
    "all",
    "today",
    "thisWeek",
    "thisMonth",
    "30days",
    "custom",
  ])
  range?: IrdRangeMode;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @IsOptional()
  @IsIn([
    "DIRECT_VOID",
    "CREDIT_NOTE",
    "SALES_RETURN",
  ])
  kind?: IrdCorrectionKind;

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

  /**
   * Backward-compatible aliases.
   * New clients should use page and pageSize.
   */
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
}

export class IrdCbmsLifecycleDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class IrdCbmsManualVerificationDto extends IrdCbmsLifecycleDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reference!: string;

  @IsIn(["IRD_PORTAL", "IRD_RESPONSE", "IRD_SUPPORT", "OTHER"])
  evidenceSource!: IrdCbmsEvidenceSource;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidenceNote?: string;

  @IsString()
  @IsIn(["CONFIRM"])
  confirmText!: "CONFIRM";
}

export class IrdCbmsBulkActionDto {
  @IsIn(["mark-failed", "retry", "skip"])
  action!: IrdCbmsBulkAction;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(250)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  logIds!: string[];

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class IrdEvidenceReportGenerateDto extends IrdQueryDto {
  @IsIn(["CSV", "JSON", "XML", "XLSX", "PDF", "PRINT"])
  format!: IrdEvidenceReportFormat;

  @IsIn([
    "TAX_INVOICES",
    "CBMS_QUEUE",
    "VOIDS_CORRECTIONS",
    "FULL_FISCAL_EVIDENCE",
    "ANNEX5_STANDARD_VIEW",
  ])
  register!: IrdEvidenceReportRegister;

  @IsIn([
    "SELECTED_OUTLET",
    "BUSINESS_WIDE",
    "LEGACY_UNASSIGNED",
  ])
  scope!: IrdEvidenceReportScope;

  @IsOptional()
  @IsIn(["ALL", "FINALIZED", "VOIDED"])
  documentStatus?: IrdEvidenceDocumentStatus;

  @IsOptional()
  @IsIn([
    "ALL",
    "PENDING",
    "SUCCESS",
    "MANUALLY_VERIFIED",
    "FAILED",
    "SKIPPED",
  ])
  cbmsStatus?: IrdEvidenceCbmsStatus;
}


export class IrdApprovalSubmissionDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  applicationReference!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  softwareVersion!: string;

  @IsDateString()
  submittedAt!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(200)
  evidenceReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidenceNote?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class IrdApprovalDecisionDto {
  @IsIn(["APPROVED", "REJECTED"])
  status!: "APPROVED" | "REJECTED";

  @IsString()
  @MinLength(3)
  @MaxLength(120)
  decisionReference!: string;

  @IsDateString()
  decidedAt!: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(200)
  evidenceReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidenceNote?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsIn(["CONFIRM_EXTERNAL_IRD_DECISION"])
  confirmText!: "CONFIRM_EXTERNAL_IRD_DECISION";
}

export class IrdTaxPeriodCreateDto {
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn!: string;

  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endsOn!: string;
}

export class IrdTaxPeriodLifecycleDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class IrdTaxPeriodFileDto extends IrdTaxPeriodLifecycleDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidenceNote?: string;
}

export class IrdCbmsCredentialConfigureDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  username!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  password!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsIn(["STORE_CBMS_CREDENTIALS"])
  confirmText!: "STORE_CBMS_CREDENTIALS";
}

export class IrdCbmsCredentialRemoveDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsIn(["REMOVE_CBMS_CREDENTIALS"])
  confirmText!: "REMOVE_CBMS_CREDENTIALS";
}

export class IrdCbmsTransportEnableDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsIn(["ENABLE_LIVE_CBMS_TRANSPORT"])
  confirmText!: "ENABLE_LIVE_CBMS_TRANSPORT";
}

export class IrdCbmsTransportDisableDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsIn(["DISABLE_LIVE_CBMS_TRANSPORT"])
  confirmText!: "DISABLE_LIVE_CBMS_TRANSPORT";
}

export class IrdCbmsTransmitDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsIn(["TRANSMIT_TO_IRD_CBMS"])
  confirmText!: "TRANSMIT_TO_IRD_CBMS";
}

export class IrdCbmsAmbiguousNotReceivedDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reference!: string;

  @IsIn(["IRD_PORTAL", "IRD_RESPONSE", "IRD_SUPPORT", "OTHER"])
  evidenceSource!: IrdCbmsEvidenceSource;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidenceNote?: string;

  @IsString()
  @IsIn(["CONFIRM_NOT_RECEIVED_BY_IRD"])
  confirmText!: "CONFIRM_NOT_RECEIVED_BY_IRD";
}

export class IrdEvidenceReportHistoryQueryDto {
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


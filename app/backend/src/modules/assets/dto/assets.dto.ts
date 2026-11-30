import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  AssetCondition,
  AssetCustodyPartyType,
  AssetEvidenceEntityType,
  AssetEvidenceType,
  AssetIncidentType,
  AssetOpeningSourceType,
  AssetDisposalMethod,
  AssetOwnershipType,
  AssetSourceType,
  FinanceFixedAssetDepreciationMethod,
} from '@prisma/client';

export class CreateAssetCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  parentCategoryId?: string;

  @IsOptional()
  @IsBoolean()
  tagRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  serialNumberExpected?: boolean;

  @IsOptional()
  @IsBoolean()
  maintenanceEligible?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  verificationFrequencyDays?: number;

  @IsOptional()
  @IsEnum(AssetOwnershipType)
  defaultOwnershipType?: AssetOwnershipType;
}

export class UpdateAssetCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  tagRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  serialNumberExpected?: boolean;

  @IsOptional()
  @IsBoolean()
  maintenanceEligible?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  verificationFrequencyDays?: number | null;

  @IsOptional()
  @IsEnum(AssetOwnershipType)
  defaultOwnershipType?: AssetOwnershipType | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class CreateAssetDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  assetNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  assetTag?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name!: string;

  @IsString()
  categoryId!: string;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  currentLocationId?: string;

  @IsOptional()
  @IsString()
  parentAssetId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  serialNumber?: string;

  @IsOptional()
  @IsEnum(AssetOwnershipType)
  ownershipType?: AssetOwnershipType;

  @IsOptional()
  @IsEnum(AssetCondition)
  condition?: AssetCondition;

  @IsOptional()
  @IsEnum(AssetSourceType)
  sourceType?: AssetSourceType;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateAssetDraftDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  assetTag?: string | null;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  outletId?: string | null;

  @IsOptional()
  @IsString()
  currentLocationId?: string | null;

  @IsOptional()
  @IsString()
  parentAssetId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  manufacturer?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  model?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  serialNumber?: string | null;

  @IsOptional()
  @IsEnum(AssetOwnershipType)
  ownershipType?: AssetOwnershipType;

  @IsOptional()
  @IsEnum(AssetCondition)
  condition?: AssetCondition;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class AssetAvailableForUseDto {
  @IsDateString()
  availableForUseDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class AssetLifecycleActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class CancelAssetDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class CreateAssetAcquisitionIntakeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  itemName!: string;

  @IsString()
  categoryId!: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  quantityExpected!: number;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  currentLocationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(AssetOwnershipType)
  ownershipType?: AssetOwnershipType;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class RegisterAssetFromIntakeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  assetNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  assetTag?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  serialNumber?: string;

  @IsOptional()
  @IsEnum(AssetCondition)
  condition?: AssetCondition;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class CancelAssetAcquisitionIntakeDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class AssignAssetCustodyDto {
  @IsEnum(AssetCustodyPartyType)
  custodianType!: AssetCustodyPartyType;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  custodianRefId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(180)
  custodianName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedAssetVersion?: number;
}

export class ReleaseAssetCustodyDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedAssetVersion?: number;
}

export class CreateAssetTransferDto {
  @IsOptional()
  @IsString()
  toOutletId?: string;

  @IsOptional()
  @IsString()
  toLocationId?: string;

  @IsOptional()
  @IsEnum(AssetCustodyPartyType)
  toCustodianType?: AssetCustodyPartyType;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  toCustodianRefId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  toCustodianName?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedAssetVersion?: number;
}

export class AssetTransferActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedTransferVersion?: number;
}


export class CreateAssetVerificationSessionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  assetIds!: string[];

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  scopeNote?: string;
}

export class RecordAssetVerificationDto {
  @IsBoolean()
  found!: boolean;

  @IsOptional()
  @IsString()
  observedOutletId?: string;

  @IsOptional()
  @IsString()
  observedLocationId?: string;

  @IsOptional()
  @IsEnum(AssetCondition)
  observedCondition?: AssetCondition;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  observedCustodianName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  discrepancyNote?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLineVersion?: number;
}

export class AssetVerificationActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedSessionVersion?: number;
}

export class CreateAssetIncidentDto {
  @IsString()
  assetId!: string;

  @IsOptional()
  @IsString()
  verificationLineId?: string;

  @IsEnum(AssetIncidentType)
  type!: AssetIncidentType;

  @IsOptional()
  @IsDateString()
  occurredAt?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  description!: string;
}

export class AssetIncidentActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedIncidentVersion?: number;
}

export class CreateAssetWarrantyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  providerName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  warrantyNumber?: string;

  @IsDateString()
  coverageStartDate!: string;

  @IsOptional()
  @IsDateString()
  coverageEndDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  contactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  contactPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  contactEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  termsSummary?: string;
}

export class AssetWarrantyActionDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedWarrantyVersion?: number;
}

export class CreateAssetEvidenceDto {
  @IsOptional()
  @IsString()
  assetId?: string;

  @IsEnum(AssetEvidenceEntityType)
  entityType!: AssetEvidenceEntityType;

  @IsString()
  @MinLength(1)
  entityId!: string;

  @IsEnum(AssetEvidenceType)
  type!: AssetEvidenceType;

  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(260)
  fileName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  mimeType?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  sizeBytes?: number;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  storageProvider!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  storageKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  checksumSha256?: string;

  @IsOptional()
  @IsDateString()
  capturedAt?: string;
}

export class AssetEvidenceActionDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedEvidenceVersion?: number;
}

export class CreateAssetOpeningLineDto {
  @IsString()
  categoryId!: string;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assetTag?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  serialNumber?: string;

  @IsOptional()
  @IsEnum(AssetOwnershipType)
  ownershipType?: AssetOwnershipType;

  @IsOptional()
  @IsEnum(AssetCondition)
  observedCondition?: AssetCondition;
}

export class CreateAssetOpeningBatchDto {
  @IsEnum(AssetOpeningSourceType)
  sourceType!: AssetOpeningSourceType;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  sourceReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => CreateAssetOpeningLineDto)
  lines!: CreateAssetOpeningLineDto[];
}

export class AssetOpeningBatchActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedBatchVersion?: number;
}

export class VerifyAssetOpeningLineDto {
  @IsBoolean()
  accepted!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  verificationNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  rejectionReason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLineVersion?: number;
}

export class CreateAssetFinanceLinkDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  sourceJournalLineId!: string;

  @IsDateString()
  acquisitionDate!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  acquisitionCost!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  residualValue?: string;

  @IsEnum(FinanceFixedAssetDepreciationMethod)
  depreciationMethod!: FinanceFixedAssetDepreciationMethod;

  @IsInt()
  @Min(1)
  @Max(1200)
  usefulLifeMonths!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  annualRatePercent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedAssetVersion?: number;
}

export class AssetFinanceLinkActionDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLinkVersion?: number;
}

export class PrepareAssetOpeningFinanceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  assetNumber!: string;

  @IsDateString()
  availableForUseDate!: string;

  @IsString()
  fiscalYearId!: string;

  @IsString()
  accountingPeriodId!: string;

  @IsDateString()
  cutoverDate!: string;

  @IsDateString()
  acquisitionDate!: string;

  @IsDateString()
  depreciationResumeDate!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  acquisitionCost!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  openingAccumulatedDepreciation!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  residualValue?: string;

  @IsEnum(FinanceFixedAssetDepreciationMethod)
  depreciationMethod!: FinanceFixedAssetDepreciationMethod;

  @IsInt()
  @Min(1)
  @Max(1200)
  remainingUsefulLifeMonths!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  annualRatePercent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLineVersion?: number;
}

export class AssetOpeningFinanceActionDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsDateString()
  postingDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLinkVersion?: number;
}

export class ActivateAssetOpeningPhysicalOnlyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  assetNumber!: string;

  @IsDateString()
  availableForUseDate!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedLineVersion?: number;
}


export class CreateAssetDisposalCaseDto {
  @IsEnum(AssetDisposalMethod)
  method!: AssetDisposalMethod;

  @IsDateString()
  disposalDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  proceedsAmount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  proceedsAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedAssetVersion?: number;
}

export class AssetDisposalActionDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedCaseVersion?: number;
}

export class ReverseAssetDisposalDto extends AssetDisposalActionDto {
  @IsDateString()
  postingDate!: string;
}

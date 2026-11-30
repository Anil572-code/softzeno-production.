import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const COMPONENT_TYPES = ['INVENTORY_ITEM', 'SUB_RECIPE'] as const;
const RECIPE_ACTIVATION_MODES = ['NOW', 'BUSINESS_DAY_START', 'EXACT_TIME', 'SCHEDULED'] as const;
const RECIPE_APPROVAL_MODES = ['PERMISSION_ONLY', 'INDEPENDENT_APPROVAL'] as const;

const RECIPE_EXCHANGE_PROFILE_MODES = [
  'FOLLOW_BUSINESS_STANDARD',
  'PINNED_VERSION',
  'OUTLET_VARIANT',
] as const;

export class UpdateRecipeCostingPolicyDto {
  @IsIn(RECIPE_APPROVAL_MODES)
  approvalMode!: 'PERMISSION_ONLY' | 'INDEPENDENT_APPROVAL';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class RecipeCostingIngredientDto {
  @IsIn(COMPONENT_TYPES)
  componentType!: 'INVENTORY_ITEM' | 'SUB_RECIPE';

  @IsOptional()
  @IsString()
  inventoryItemId?: string;

  @IsOptional()
  @IsString()
  subRecipeId?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  quantity!: number;

  @IsOptional()
  @IsString()
  unitId?: string;

  @IsOptional()
  @IsString()
  unitLabel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(99.9999)
  wastePercent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.00000001)
  mappingConversionFactor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  @Max(100)
  yieldPercent?: number;

  @IsOptional()
  @IsBoolean()
  mappingConfirmed?: boolean;

  @IsOptional()
  @IsString()
  sourceComponentId?: string;

  @IsOptional()
  @IsString()
  sourceInventoryItemId?: string;

  @IsOptional()
  @IsString()
  sourceSubRecipeId?: string;

  @IsOptional()
  @IsString()
  sourceSubRecipeVersionId?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateRecipeCostingRecipeDto {
  @IsString()
  menuItemId!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  outputQuantity?: number;

  @IsOptional()
  @IsString()
  outputUnitId?: string;

  @IsOptional()
  @IsString()
  outputUnitLabel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  portionCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(99.9999)
  preparationLossPercent?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RecipeCostingIngredientDto)
  ingredients?: RecipeCostingIngredientDto[];
}

export class UpdateRecipeCostingVersionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  outputQuantity!: number;

  @IsOptional()
  @IsString()
  outputUnitId?: string;

  @IsOptional()
  @IsString()
  outputUnitLabel?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  portionCount!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(99.9999)
  preparationLossPercent!: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RecipeCostingIngredientDto)
  ingredients!: RecipeCostingIngredientDto[];
}

export class RecipeCostingActionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateRecipeCostingVersionDto {
  @IsOptional()
  @IsString()
  notes?: string;
}

export class RecipeCostingApproveDto extends RecipeCostingActionDto {
  @IsIn(RECIPE_ACTIVATION_MODES)
  activationMode!: 'NOW' | 'BUSINESS_DAY_START' | 'EXACT_TIME' | 'SCHEDULED';

  @IsOptional()
  @IsDateString()
  effectiveDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  effectiveTime?: string;
}

export class RecipeCostingActivateDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class RecipeCostingRecipeActionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}


const RECIPE_COST_SCOPES = ['BUSINESS', 'OUTLET'] as const;

export class RecipeCostPreviewQueryDto {
  @IsOptional()
  @IsIn(RECIPE_COST_SCOPES)
  scope?: 'BUSINESS' | 'OUTLET';

  @IsOptional()
  @IsString()
  outletId?: string;
}

export class UpsertRecipeManualCostOverrideDto {
  @IsString()
  inventoryItemId!: string;

  @IsOptional()
  @IsString()
  outletId?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  unitCost!: number;

  @IsString()
  reason!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}

export class DeactivateRecipeManualCostOverrideDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  reason!: string;
}

export class RunRecipeCostAnalysisDto {
  @IsDateString()
  dateFrom!: string;

  @IsDateString()
  dateTo!: string;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  menuItemId?: string;
}

export class RecipeCostingExchangeIngredientMappingDto {
  @IsString()
  sourceInventoryItemId!: string;

  @IsString()
  destinationInventoryItemId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.00000001)
  conversionFactor!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  @Max(100)
  yieldPercent!: number;

  @IsBoolean()
  confirmed!: boolean;

  @IsOptional()
  @IsString()
  note?: string;
}

export class RecipeCostingExchangeFormulaDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  outputQuantity!: number;

  @IsOptional()
  @IsString()
  outputUnitId?: string;

  @IsOptional()
  @IsString()
  outputUnitLabel?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  portionCount!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(99.9999)
  preparationLossPercent!: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RecipeCostingExchangeComponentDraftDto {
  @IsOptional()
  @IsString()
  sourceComponentId?: string;

  @IsIn(COMPONENT_TYPES)
  componentType!: 'INVENTORY_ITEM' | 'SUB_RECIPE';

  @IsOptional()
  @IsString()
  sourceInventoryItemId?: string;

  @IsOptional()
  @IsString()
  sourceSubRecipeId?: string;

  @IsOptional()
  @IsString()
  sourceSubRecipeVersionId?: string;

  @IsOptional()
  @IsString()
  destinationInventoryItemId?: string;

  @IsOptional()
  @IsString()
  destinationSubRecipeId?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  quantity!: number;

  @IsOptional()
  @IsString()
  unitId?: string;

  @IsOptional()
  @IsString()
  unitLabel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(99.9999)
  wastePercent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.00000001)
  conversionFactor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  @Max(100)
  yieldPercent?: number;

  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;

  @IsOptional()
  @IsString()
  note?: string;
}

export class SaveRecipeCostingExchangeDraftDto {
  @IsString()
  sourceOutletId!: string;

  @IsString()
  sourceVersionId!: string;

  @IsOptional()
  @IsString()
  destinationMenuItemId?: string;

  @IsIn(RECIPE_EXCHANGE_PROFILE_MODES)
  profileMode!: 'FOLLOW_BUSINESS_STANDARD' | 'PINNED_VERSION' | 'OUTLET_VARIANT';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => RecipeCostingExchangeIngredientMappingDto)
  ingredientMappings?: RecipeCostingExchangeIngredientMappingDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => RecipeCostingExchangeFormulaDto)
  formula?: RecipeCostingExchangeFormulaDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RecipeCostingExchangeComponentDraftDto)
  components?: RecipeCostingExchangeComponentDraftDto[];

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedDraftVersion?: number;
}

export class ApplyRecipeCostingExchangeDto extends SaveRecipeCostingExchangeDraftDto {
  @IsBoolean()
  confirmed!: boolean;
}


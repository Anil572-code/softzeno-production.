import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateOperationRulesDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  timezone: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, {
    message: 'Cutoff time must be in HH:mm format.',
  })
  cutoffTime: string;

  @IsBoolean()
  openingCashCountRequired: boolean;

  @IsBoolean()
  closingCashCountRequired: boolean;

  @IsBoolean()
  cashVarianceReasonRequired: boolean;

  @IsBoolean()
  dayOutCloseCheckRequired: boolean;

  @IsBoolean()
  currentCashSessionClosesOnDayOut: boolean;

  @IsBoolean()
  allowBackdatedBusinessDay: boolean;

  @IsIn(['SHARED_AUTHORIZED_STAFF', 'ASSIGNED_ATTENDANT_ONLY'])
  orderHandlingPolicy:
    | 'SHARED_AUTHORIZED_STAFF'
    | 'ASSIGNED_ATTENDANT_ONLY';

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000000)
  varianceApprovalThreshold: number;

  @IsIn(['SIMPLE', 'CONDITIONAL', 'CONTROLLED'])
  procurementWorkflowMode: 'SIMPLE' | 'CONDITIONAL' | 'CONTROLLED';

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(10000000)
  procurementDirectPurchaseLimit: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(10000000)
  procurementDirectReceiptLimit: number;

  @IsBoolean()
  procurementIndependentPurchaseApproval: boolean;

  @IsBoolean()
  procurementIndependentReceivingApproval: boolean;

  @IsBoolean()
  procurementIndependentSupplierBillApproval: boolean;

  @IsBoolean()
  procurementIndependentApprovalForRejectedGoods: boolean;

  @IsBoolean()
  recipeIndependentApproval: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  recipeApprovalPolicyVersion: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeReason?: string;
}

import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';

export class OrderItemChargeTreatmentSelectionDto {
  @IsString()
  @IsNotEmpty()
  orderItemId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity?: number;
}

export class ApplyOrderItemChargeTreatmentDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemChargeTreatmentSelectionDto)
  items!: OrderItemChargeTreatmentSelectionDto[];

  @IsString()
  @IsIn(['NON_CHARGEABLE', 'COMPLIMENTARY'])
  treatment!: 'NON_CHARGEABLE' | 'COMPLIMENTARY';

  @IsString()
  @IsIn([
    'GUEST_RECOVERY',
    'COURTESY',
    'PROMOTION',
    'LOYALTY_REWARD',
    'SERVICE_FAILURE',
    'QUALITY_ISSUE',
    'WRONG_ITEM',
    'MANAGEMENT_WAIVER',
    'OTHER',
  ])
  reasonCode!:
    | 'GUEST_RECOVERY'
    | 'COURTESY'
    | 'PROMOTION'
    | 'LOYALTY_REWARD'
    | 'SERVICE_FAILURE'
    | 'QUALITY_ISSUE'
    | 'WRONG_ITEM'
    | 'MANAGEMENT_WAIVER'
    | 'OTHER';

  @IsString()
  @MinLength(3)
  @MaxLength(220)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RevokeOrderItemChargeTreatmentDto {
  @IsString()
  @MinLength(3)
  @MaxLength(220)
  reason!: string;
}

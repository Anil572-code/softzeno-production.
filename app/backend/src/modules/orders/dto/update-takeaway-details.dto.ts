import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  TAKEAWAY_FULFILLMENT_TYPES,
  TAKEAWAY_ORDER_CHANNELS,
  type TakeawayFulfillmentTypeInput,
  type TakeawayOrderChannelInput,
} from './create-order.dto';

export class UpdateTakeawayDetailsDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  customerName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string | null;

  @IsOptional()
  @IsIn(TAKEAWAY_FULFILLMENT_TYPES)
  fulfillmentType?: TakeawayFulfillmentTypeInput;

  @IsOptional()
  @IsIn(TAKEAWAY_ORDER_CHANNELS)
  orderChannel?: TakeawayOrderChannelInput;

  @IsOptional()
  @IsISO8601()
  requestedFulfillmentAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  fulfillmentNote?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(350)
  deliveryAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deliveryArea?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  takeawayAdvanceDraftAmount?: number | null;
}

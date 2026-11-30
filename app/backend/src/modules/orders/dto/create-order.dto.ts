import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const TAKEAWAY_FULFILLMENT_TYPES = ['PICKUP', 'DELIVERY'] as const;
export const TAKEAWAY_ORDER_CHANNELS = ['WALK_IN', 'PHONE', 'ONLINE'] as const;

export type TakeawayFulfillmentTypeInput =
  (typeof TAKEAWAY_FULFILLMENT_TYPES)[number];
export type TakeawayOrderChannelInput =
  (typeof TAKEAWAY_ORDER_CHANNELS)[number];

export class CreateOrderDto {
  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  tableId?: string;

  // Exact reservation/version displayed in the explicit seating confirmation.
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reservationId?: string;

  @IsOptional()
  @IsISO8601()
  reservationVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  expectedSeatedReservationId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  coverCount?: number;

  @IsOptional()
  @IsString()
  assignedAttendantUserId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  customerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsIn(TAKEAWAY_FULFILLMENT_TYPES)
  fulfillmentType?: TakeawayFulfillmentTypeInput;

  @IsOptional()
  @IsIn(TAKEAWAY_ORDER_CHANNELS)
  orderChannel?: TakeawayOrderChannelInput;

  @IsOptional()
  @IsISO8601()
  requestedFulfillmentAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  fulfillmentNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(350)
  deliveryAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deliveryArea?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  takeawayAdvanceDraftAmount?: number;
}

import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsIn, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class AccommodationRoomFoodItemDto {
  @IsString() @MaxLength(120) menuItemId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(99) quantity!: number;
  @IsOptional() @IsString() @MaxLength(250) preparationNote?: string;
}
export class CreateAccommodationRoomFoodOrderDto {
  // The active room stay reviewed by the operator; the server verifies it under the room lock.
  @IsString() @Matches(/^[a-zA-Z0-9_-]{5,120}$/) expectedReservationId!: string;
  @IsString() @Matches(/^[a-zA-Z0-9_-]{16,100}$/) requestKey!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true })
  @Type(() => AccommodationRoomFoodItemDto) items!: AccommodationRoomFoodItemDto[];
  @IsOptional() @IsString() @MaxLength(240) note?: string;
}

// Optimistic snapshot checks include every draft line. An unrelated edit made
// after the operator loaded the draft must be detected before mutation.
export class AccommodationRoomFoodExpectedLineDto {
  @IsString() @MaxLength(120) id!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(99) quantity!: number;
  @IsISO8601() updatedAt!: string;
}
export class AccommodationRoomFoodDraftBaseDto {
  @IsString() @Matches(/^[a-zA-Z0-9_-]{5,120}$/) expectedReservationId!: string;
  @IsISO8601() expectedUpdatedAt!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true })
  @Type(() => AccommodationRoomFoodExpectedLineDto) expectedItems!: AccommodationRoomFoodExpectedLineDto[];
}
export class UpdateAccommodationRoomFoodDraftDto extends AccommodationRoomFoodDraftBaseDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true })
  @Type(() => AccommodationRoomFoodItemDto) items!: AccommodationRoomFoodItemDto[];
  @IsOptional() @IsString() @MaxLength(240) note?: string;
}
export class CancelAccommodationRoomFoodDraftDto extends AccommodationRoomFoodDraftBaseDto {
  @IsString() @MaxLength(240) reason!: string;
}

// Governed full cancellation: exactly one explicit preparation disposition.
export class CancelAccommodationPlacedRoomFoodDto extends AccommodationRoomFoodDraftBaseDto {
  @IsString() @MaxLength(180) reason!: string;
  @IsString() @Matches(/^[a-zA-Z0-9_-]{12,100}$/) requestId!: string;
  @IsBoolean() confirmUnprepared!: boolean;
  @IsOptional() @IsBoolean() confirmPrepared?: boolean;
}

/** Non-posting routing request. No client-provided amount or fiscal identity. */
export class RoomFolioRoutingDto {
  @IsIn(['REQUEST','WITHDRAW']) operation!: 'REQUEST'|'WITHDRAW';
  @IsString() @Matches(/^[a-zA-Z0-9_-]{5,120}$/) expectedReservationId!: string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) expectedFingerprint!: string;
  @IsString() @Matches(/^[a-zA-Z0-9_-]{16,100}$/) requestKey!: string;
  @IsOptional() @IsString() @Matches(/^[a-zA-Z0-9_-]{5,120}$/) expectedRequestId?: string;
}

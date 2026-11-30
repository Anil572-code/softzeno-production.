import { IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export enum GuestServiceCategoryInput {
  TOWELS = 'TOWELS',
  LAUNDRY = 'LAUNDRY',
  AMENITIES = 'AMENITIES',
  ROOM_ASSISTANCE = 'ROOM_ASSISTANCE',
  OTHER = 'OTHER',
}
export enum GuestServiceStatusInput {
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}
export enum CurrentGuestServiceStatusInput {
  REQUESTED = 'REQUESTED',
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
}
export class CreateGuestServiceDto {
  @IsUUID('4') requestKey!: string;
  // Optional for existing API callers. New Room Portal submissions always bind to
  // the reservation the operator reviewed; the service rejects stale stays.
  @IsOptional() @IsString() @Length(1, 128) expectedReservationId?: string;
  @IsEnum(GuestServiceCategoryInput) category!: GuestServiceCategoryInput;
  @IsString() @Length(3, 250) description!: string;
}
export class AdvanceGuestServiceDto {
  @IsEnum(CurrentGuestServiceStatusInput) expectedStatus!: CurrentGuestServiceStatusInput;
  @IsEnum(GuestServiceStatusInput) status!: GuestServiceStatusInput;
  @IsOptional() @IsString() @Length(3, 250) note?: string;
}

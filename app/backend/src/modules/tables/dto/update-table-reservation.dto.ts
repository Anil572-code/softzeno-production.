import { IsDateString, IsIn, IsInt, IsOptional, IsString, Min, Length } from 'class-validator';

export class UpdateTableReservationDto {
  @IsDateString()
  reservationVersion!: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  guests?: number;

  @IsOptional()
  @IsDateString()
  reservedAt?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

// Explicit source/version prevents a stale confirmation from affecting a moved booking.
export class ReservationActionVersionDto {
  @IsString()
  @Length(1, 120)
  sourceTableId!: string;

  @IsDateString()
  reservationVersion!: string;
}

export class MoveTableReservationDto extends ReservationActionVersionDto {
  @IsString()
  @Length(1, 120)
  targetTableId!: string;
}

// Fixed reason codes avoid storing guest contact information in audit logs.
export class CloseTableReservationDto extends ReservationActionVersionDto {
  @IsIn(['CANCELLED', 'NO_SHOW'])
  outcome!: 'CANCELLED' | 'NO_SHOW';

  @IsIn(['GUEST_CANCELLED', 'STAFF_CANCELLED', 'DUPLICATE', 'OTHER', 'GUEST_DID_NOT_ARRIVE'])
  reason!: string;
}

export class CloseNoSaleReservationDto extends ReservationActionVersionDto {
  @IsIn(['GUEST_LEFT_WITHOUT_ORDER'])
  reason!: 'GUEST_LEFT_WITHOUT_ORDER';
}

export class CloseLinkedNoSaleReservationDto extends CloseNoSaleReservationDto {
  @IsString()
  @Length(1, 120)
  reservationId!: string;
}

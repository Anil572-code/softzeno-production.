import { IsEmail, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

// Dates are property-local calendar days, not browser timestamps.
export class ReservationPeriodDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) arrivalDate!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) departureDate!: string;
}
export class CreateReservationDto extends ReservationPeriodDto {
  @IsString() @Length(1, 120) unitId!: string;
  @IsString() @Length(1, 120) guestName!: string;
  @IsOptional() @IsString() @Length(1, 40) guestPhone?: string;
  @IsOptional() @IsEmail() @Length(1, 160) guestEmail?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(30) guestCount!: number;
  @IsOptional() @IsString() @Length(1, 500) notes?: string;
}

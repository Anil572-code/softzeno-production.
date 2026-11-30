import { IsEnum, IsString, Length, Matches } from 'class-validator';
export enum GuestEntryKindInput { CHARGE='CHARGE', CREDIT='CREDIT' }
export class AddGuestEntryDto {
  @IsEnum(GuestEntryKindInput) kind!: GuestEntryKindInput;
  @IsString() @Matches(/^\d{1,10}(\.\d{1,2})?$/) amount!: string;
  @IsString() @Length(3,200) description!: string;
  @IsString() @Length(8,80) requestKey!: string;
}
/** Only an amount is accepted. The source/stay, description and idempotency
 * key come from verified database records and can never be supplied by a client. */
export class AddGuestServiceChargeDto {
  @IsString() @Matches(/^\d{1,10}(\.\d{1,2})?$/) amount!: string;
}

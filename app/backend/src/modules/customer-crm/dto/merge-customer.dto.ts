import { IsString, MaxLength } from 'class-validator';

export class MergeCustomerDto {
  @IsString()
  sourceCustomerId!: string;

  @IsString()
  targetCustomerId!: string;

  @IsString()
  @MaxLength(500)
  reason!: string;
}

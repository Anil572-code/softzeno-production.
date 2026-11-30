import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
export class UpdateBusinessProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  legalName: string;
  // Deprecated compatibility input. The active product no longer exposes
  // a separate trade name; the service ignores this value for fiscal identity.
  @IsOptional()
  @IsString()
  @MaxLength(180)
  tradeName?: string;
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{9}$/, {
    message: 'PAN / VAT No. must be exactly 9 digits.',
  })
  panVatNo: string;
  @IsBoolean()
  vatRegistered: boolean;
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  registeredAddress: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  province?: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  district: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  municipality: string;
  @IsOptional()
  @IsString()
  @MaxLength(20)
  wardNo?: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  phone: string;
  @IsOptional()
  @IsEmail()
  @MaxLength(120)
  email?: string;
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z0-9-]{2,16}$/, {
    message: 'Branch code must be 2-16 characters using A-Z, 0-9 or hyphen.',
  })
  branchCode: string;
  @IsOptional()
  @IsString()
  @MaxLength(32)
  invoicePrefix?: string;
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  defaultVatRate: number;
}
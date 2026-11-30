import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class PreviewFiscalIdentityChangeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  legalName: string;

  // Backward-compatible input only. Trade name is no longer an active
  // fiscal identity field and is ignored by the verified-change service.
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

  @IsString()
  @MaxLength(80)
  province: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  district: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  municipality: string;

  @IsString()
  @MaxLength(20)
  wardNo: string;

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;
}

export class ApplyFiscalIdentityChangeDto extends PreviewFiscalIdentityChangeDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedProfileVersion: number;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  impactFingerprint: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  confirmation: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  currentPassword: string;
}

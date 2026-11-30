import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  CustomerSegmentStatus,
  CustomerSegmentType,
} from '@prisma/client';

export enum CustomerSegmentLogic {
  AND = 'AND',
  OR = 'OR',
}

export enum CustomerSegmentField {
  LIFETIME_SPEND = 'LIFETIME_SPEND',
  ORDER_COUNT = 'ORDER_COUNT',
  FINALIZED_INVOICE_COUNT = 'FINALIZED_INVOICE_COUNT',
  LAST_VISIT_DAYS = 'LAST_VISIT_DAYS',
  CREATED_DAYS = 'CREATED_DAYS',
  TAG = 'TAG',
  MARKETING_CONSENT = 'MARKETING_CONSENT',
  BIRTHDAY_MONTH = 'BIRTHDAY_MONTH',
  HAS_PHONE = 'HAS_PHONE',
  HAS_EMAIL = 'HAS_EMAIL',
}

export enum CustomerSegmentOperator {
  EQ = 'EQ',
  NEQ = 'NEQ',
  GT = 'GT',
  GTE = 'GTE',
  LT = 'LT',
  LTE = 'LTE',
  CONTAINS = 'CONTAINS',
  NOT_CONTAINS = 'NOT_CONTAINS',
}

export class CustomerSegmentConditionDto {
  @IsEnum(CustomerSegmentField)
  field!: CustomerSegmentField;

  @IsEnum(CustomerSegmentOperator)
  operator!: CustomerSegmentOperator;

  @IsOptional()
  value?: string | number | boolean;
}

export class CustomerSegmentRulesDto {
  @IsEnum(CustomerSegmentLogic)
  logic!: CustomerSegmentLogic;

  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => CustomerSegmentConditionDto)
  conditions!: CustomerSegmentConditionDto[];
}

export class CreateCustomerSegmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsEnum(CustomerSegmentType)
  type!: CustomerSegmentType;

  @IsOptional()
  @ValidateNested()
  @Type(() => CustomerSegmentRulesDto)
  rules?: CustomerSegmentRulesDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @ArrayUnique()
  @IsString({ each: true })
  customerIds?: string[];
}

export class UpdateCustomerSegmentDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CustomerSegmentRulesDto)
  rules?: CustomerSegmentRulesDto;
}

export class ReplaceCustomerSegmentMembersDto {
  @IsArray()
  @ArrayMaxSize(2000)
  @ArrayUnique()
  @IsString({ each: true })
  customerIds!: string[];
}

export class CustomerSegmentReasonDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class CustomerSegmentQueryDto {
  @IsOptional()
  @IsEnum(CustomerSegmentStatus)
  status?: CustomerSegmentStatus;
}

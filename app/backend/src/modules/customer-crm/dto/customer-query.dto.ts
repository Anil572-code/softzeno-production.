import { CustomerStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString } from 'class-validator';

export class CustomerQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsEnum(CustomerStatus)
  status?: CustomerStatus;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;
}

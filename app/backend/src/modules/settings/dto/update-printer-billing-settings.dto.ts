import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const PRINTER_CONNECTION_TYPES = [
  'WINDOWS_QUEUE',
  'NETWORK_ESC_POS',
] as const;

export const PRINTER_PAPER_PROFILES = [
  'THERMAL_58',
  'THERMAL_80',
  'A4',
] as const;

export const PRINTER_ROLES = [
  'CUSTOMER_RECEIPT',
  'FINAL_INVOICE',
  'PROVISIONAL_BILL',
  'KITCHEN_KOT',
  'BAR_BOT',
  'PRODUCTION_TICKET',
  'REPORT',
] as const;

export const PRINTER_DEVICE_STATUSES = [
  'ACTIVE',
  'INACTIVE',
] as const;

export class PrinterDeviceSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code: string;

  @IsString()
  @IsIn(PRINTER_CONNECTION_TYPES)
  connectionType: (typeof PRINTER_CONNECTION_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(180)
  windowsQueueName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  networkHost?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  networkPort?: number | null;

  @IsString()
  @IsIn(PRINTER_PAPER_PROFILES)
  paperProfile: (typeof PRINTER_PAPER_PROFILES)[number];

  @IsArray()
  @ArrayUnique()
  @IsIn(PRINTER_ROLES, { each: true })
  roles: Array<(typeof PRINTER_ROLES)[number]>;

  @IsBoolean()
  autoCut: boolean;

  @IsBoolean()
  cashDrawer: boolean;

  @IsBoolean()
  buzzer: boolean;

  @IsString()
  @IsIn(PRINTER_DEVICE_STATUSES)
  status: (typeof PRINTER_DEVICE_STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class PrinterRoutingSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  productionDepartmentId: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  primaryPrinterId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  fallbackPrinterId?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  copies: number;

  @IsBoolean()
  autoFallback: boolean;

  @IsBoolean()
  enabled: boolean;
}

export class ProductionPrintRouteSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  primaryPrinterId?: string | null;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  mirrorPrinterIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  fallbackPrinterId?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  copies: number;

  @IsBoolean()
  autoFallback: boolean;

  @IsBoolean()
  enabled: boolean;
}

export class ProductionDepartmentRouteAssignmentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  productionDepartmentId: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  routeId?: string | null;
}

export class PrinterDocumentPolicyDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customerReceiptPrinterId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  finalInvoicePrinterId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  provisionalBillPrinterId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  reportPrinterId?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  receiptCopies: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  provisionalBillCopies: number;

  @IsBoolean()
  showLogo: boolean;

  @IsBoolean()
  showServerName: boolean;

  @IsBoolean()
  showTableName: boolean;

  @IsBoolean()
  autoOpenCashDrawerOnCash: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  headerText?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  footerText?: string | null;
}

export class UpdatePrinterBillingSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  expectedUpdatedAt?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrinterDeviceSettingsDto)
  printers: PrinterDeviceSettingsDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrinterRoutingSettingsDto)
  routing?: PrinterRoutingSettingsDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionPrintRouteSettingsDto)
  productionRoutes?: ProductionPrintRouteSettingsDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionDepartmentRouteAssignmentDto)
  departmentRouteAssignments?: ProductionDepartmentRouteAssignmentDto[];

  @ValidateNested()
  @Type(() => PrinterDocumentPolicyDto)
  documentPolicy: PrinterDocumentPolicyDto;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  changeReason: string;
}

export class UpdateProductionDepartmentPrintRouteDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  expectedUpdatedAt?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  productionDepartmentId: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  routeId?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  changeReason: string;
}

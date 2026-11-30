import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  ApplyFiscalIdentityChangeDto,
  PreviewFiscalIdentityChangeDto,
} from '../dto/fiscal-identity-change.dto';
import { UpdateBusinessProfileDto } from '../dto/update-business-profile.dto';
import { UpdateCustomerDocumentPolicyDto } from '../dto/update-customer-document-policy.dto';
import { UpdateOperationRulesDto } from '../dto/update-operation-rules.dto';
import {
  UpdatePrinterBillingSettingsDto,
  UpdateProductionDepartmentPrintRouteDto,
} from '../dto/update-printer-billing-settings.dto';
import { SettingsService } from '../services/settings.service';

type AuthenticatedRequest = Request & {
  user?: {
    id?: string;
    businessId?: string;
    role?: string;
    email?: string;
  };
};

function firstHeaderString(value: unknown) {
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === 'string' && first.trim() ? first.trim() : undefined;
  }
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function requireWorkContextOutlet(req: Request, suppliedOutletId?: string) {
  const selectedOutletId =
    firstHeaderString(req.headers?.['x-softzeno-outlet-id']) ||
    firstHeaderString(req.headers?.['x-outlet-id']);

  if (!selectedOutletId) {
    throw new BadRequestException({
      code: 'OUTLET_CONTEXT_REQUIRED',
      message: 'Select an outlet in Work Context before using this Settings workspace.',
    });
  }

  const supplied = String(suppliedOutletId ?? '').trim();
  if (supplied && supplied !== selectedOutletId) {
    throw new BadRequestException({
      code: 'OUTLET_CONTEXT_MISMATCH',
      message: 'The requested outlet does not match the current Work Context.',
    });
  }

  return selectedOutletId;
}

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('settings.business.view')
  @Get('business-profile')
  getBusinessProfile(@Req() req: AuthenticatedRequest) {
    return this.settingsService.getBusinessProfile(req.user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('OWNER')
  @Permissions('settings.business.manage')
  @Put('business-profile')
  updateBusinessProfile(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateBusinessProfileDto,
  ) {
    return this.settingsService.updateBusinessProfile(req.user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('OWNER')
  @Permissions('settings.business.manage')
  @Post('fiscal-identity-change/preview')
  previewFiscalIdentityChange(
    @Req() req: AuthenticatedRequest,
    @Body() dto: PreviewFiscalIdentityChangeDto,
  ) {
    return this.settingsService.previewFiscalIdentityChange(req.user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('OWNER')
  @Permissions('settings.business.manage')
  @Post('fiscal-identity-change/apply')
  applyFiscalIdentityChange(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ApplyFiscalIdentityChangeDto,
  ) {
    return this.settingsService.applyFiscalIdentityChange(req.user, dto);
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.view')
  @Get('customer-document-policy')
  getCustomerDocumentPolicy(@Req() req: AuthenticatedRequest) {
    return this.settingsService.getCustomerDocumentPolicy(req.user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('OWNER')
  @Permissions('settings.printer.manage')
  @Put('customer-document-policy')
  updateCustomerDocumentPolicy(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateCustomerDocumentPolicyDto,
  ) {
    return this.settingsService.updateCustomerDocumentPolicy(req.user, dto);
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.operation.view')
  @Get('operation-rules')
  getOperationRules(
    @Req() req: AuthenticatedRequest,
    @Query('outletId') outletId?: string,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, outletId);
    return this.settingsService.getOperationRules(req.user, selectedOutletId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions('settings.operation.view')
  @Get('order-handling-policy')
  getOrderHandlingPolicy(
    @Req() req: AuthenticatedRequest,
    @Query('outletId') outletId?: string,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, outletId);
    return this.settingsService.getOrderHandlingPolicy(req.user, selectedOutletId);
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.operation.manage')
  @Put('operation-rules')
  updateOperationRules(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateOperationRulesDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, dto.outletId);
    return this.settingsService.updateOperationRules(req.user, {
      ...dto,
      outletId: selectedOutletId,
    });
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.view')
  @Get('printer-billing')
  getPrinterBillingSettings(
    @Req() req: AuthenticatedRequest,
    @Query('outletId') outletId?: string,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, outletId);
    return this.settingsService.getPrinterBillingSettings(req.user, selectedOutletId);
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Put('printer-billing')
  updatePrinterBillingSettings(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdatePrinterBillingSettingsDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, dto.outletId);
    return this.settingsService.updatePrinterBillingSettings(req.user, {
      ...dto,
      outletId: selectedOutletId,
    });
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Put('printer-billing/department-route')
  updateProductionDepartmentPrintRoute(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateProductionDepartmentPrintRouteDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, dto.outletId);
    return this.settingsService.updateProductionDepartmentPrintRoute(
      req.user,
      {
        ...dto,
        outletId: selectedOutletId,
      },
    );
  }
}

import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { CrmBusinessWideScopeGuard } from '../guards/crm-business-wide-scope.guard';
import {
  CreateCustomerTierDto,
  CustomerTierReasonDto,
  UpdateCustomerTierDto,
} from '../dto/customer-tier.dto';
import { CustomerTiersService } from '../services/customer-tiers.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/tiers')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard, CrmBusinessWideScopeGuard)
export class CustomerTiersController {
  constructor(private readonly tiersService: CustomerTiersService) {}

  @Get()
  @Permissions('crm.tiers.view')
  list(@Req() req: AuthRequest) {
    return this.tiersService.list(req.user.businessId);
  }

  @Get('customers/:customerId/membership')
  @Permissions('crm.tiers.view')
  membershipForCustomer(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    return this.tiersService.membershipForCustomer(
      req.user.businessId,
      customerId,
    );
  }

  @Post()
  @Permissions('crm.tiers.manage')
  create(@Req() req: AuthRequest, @Body() dto: CreateCustomerTierDto) {
    return this.tiersService.create(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Patch(':tierId')
  @Permissions('crm.tiers.manage')
  update(
    @Req() req: AuthRequest,
    @Param('tierId') tierId: string,
    @Body() dto: UpdateCustomerTierDto,
  ) {
    return this.tiersService.update(
      req.user.businessId,
      req.user.userId,
      tierId,
      dto,
    );
  }

  @Post('recalculate/all')
  @Permissions('crm.tiers.manage')
  recalculateAll(@Req() req: AuthRequest) {
    return this.tiersService.recalculateAll(
      req.user.businessId,
      req.user.userId,
    );
  }

  @Post('recalculate/customer/:customerId')
  @Permissions('crm.tiers.manage')
  recalculateCustomer(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    return this.tiersService.recalculateCustomer(
      req.user.businessId,
      customerId,
      req.user.userId,
    );
  }

  @Get('audit/all')
  @Permissions('crm.tiers.view')
  audit(@Req() req: AuthRequest) {
    return this.tiersService.audit(req.user.businessId);
  }

  @Post(':tierId/archive')
  @Permissions('crm.tiers.manage')
  archive(
    @Req() req: AuthRequest,
    @Param('tierId') tierId: string,
    @Body() dto: CustomerTierReasonDto,
  ) {
    return this.tiersService.archive(
      req.user.businessId,
      req.user.userId,
      tierId,
      dto.reason,
    );
  }
}

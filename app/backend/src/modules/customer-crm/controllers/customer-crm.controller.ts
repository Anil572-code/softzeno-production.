import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
import { ArchiveCustomerDto } from '../dto/archive-customer.dto';
import { CreateCustomerDto } from '../dto/create-customer.dto';
import { CustomerQueryDto } from '../dto/customer-query.dto';
import { MergeCustomerDto } from '../dto/merge-customer.dto';
import { UpdateCustomerDto } from '../dto/update-customer.dto';
import { CrmBusinessWideScopeGuard } from '../guards/crm-business-wide-scope.guard';
import { CustomerCrmService } from '../services/customer-crm.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
export class CustomerCrmController {
  constructor(private readonly customerCrmService: CustomerCrmService) {}

  @Get()
  @Permissions('crm.view')
  list(@Req() req: AuthRequest, @Query() query: CustomerQueryDto) {
    return this.customerCrmService.list(req.user.businessId, query);
  }

  @Get('lookup')
  @Permissions('crm.lookup')
  lookup(@Req() req: AuthRequest, @Query('q') q?: string) {
    return this.customerCrmService.lookup(req.user.businessId, q);
  }

  @Get('reports/operational-summary')
  @Permissions('crm.view', 'crm.analytics.view')
  operationalSummary(@Req() req: AuthRequest, @Query('days') days?: string) {
    return this.customerCrmService.operationalSummary(req.user, days);
  }

  @Get('membership/access')
  @Permissions('crm.view')
  membershipAccess(@Req() req: AuthRequest) {
    return this.customerCrmService.membershipAccess(req.user);
  }

  @Get('membership/summary')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.membership.operate')
  membershipSummary(@Req() req: AuthRequest) {
    return this.customerCrmService.membershipSummary(req.user);
  }

  @Post(':customerId/memberships/:periodId/usage')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.membership.operate')
  recordMembershipUsage(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Param('periodId') periodId: string, @Body() body: unknown) {
    return this.customerCrmService.recordMembershipUsage(req.user, customerId, periodId, body);
  }

  @Post(':customerId/memberships/:periodId/usage/:usageId/void')
  @Permissions('crm.view', 'crm.customer.edit', 'crm.loyalty.program.manage')
  voidMembershipUsage(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Param('periodId') periodId: string, @Param('usageId') usageId: string, @Body() body: unknown) {
    return this.customerCrmService.voidMembershipUsage(req.user, customerId, periodId, usageId, body);
  }

  @Get('membership/plans')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.membership.operate')
  membershipPlans(@Req() req: AuthRequest) {
    return this.customerCrmService.membershipPlans(req.user);
  }

  @Post('membership/plans')
  @Permissions('crm.view', 'crm.loyalty.program.manage')
  createMembershipPlan(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.customerCrmService.createMembershipPlan(req.user, body);
  }

  @Post('membership/plans/:planId/retire')
  @Permissions('crm.view', 'crm.loyalty.program.manage')
  retireMembershipPlan(@Req() req: AuthRequest, @Param('planId') planId: string) {
    return this.customerCrmService.retireMembershipPlan(req.user, planId);
  }

  @Get(':customerId/memberships')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.membership.operate')
  customerMemberships(@Req() req: AuthRequest, @Param('customerId') customerId: string) {
    return this.customerCrmService.customerMemberships(req.user, customerId);
  }

  @Post(':customerId/memberships')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.membership.operate')
  recordMembershipPayment(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Body() body: unknown) {
    return this.customerCrmService.recordMembershipPayment(req.user, customerId, body);
  }

  @Post(':customerId/memberships/:periodId/cancel')
  @Permissions('crm.view', 'crm.customer.edit', 'crm.loyalty.program.manage')
  cancelMembershipPeriod(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Param('periodId') periodId: string, @Body() body: unknown) {
    return this.customerCrmService.cancelMembershipPeriod(req.user, customerId, periodId, body);
  }

  @Get(':customerId/history')
  @Permissions('crm.view')
  async history(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    const scope = await this.customerCrmService.authorizedCommercialOutletScope(req.user);
    return this.customerCrmService.history(
      req.user.businessId,
      customerId,
      scope,
    );
  }

  @Get(':customerId/interactions')
  @Permissions('crm.view')
  @UseGuards(CrmBusinessWideScopeGuard)
  interactions(@Req() req: AuthRequest, @Param('customerId') customerId: string) {
    return this.customerCrmService.listInteractions(req.user.businessId, customerId);
  }

  @Post(':customerId/interactions')
  @Permissions('crm.view', 'crm.customer.edit')
  @UseGuards(CrmBusinessWideScopeGuard)
  recordInteraction(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Body() body: unknown,
  ) {
    return this.customerCrmService.recordInteraction(
      req.user.businessId, req.user.userId, customerId, body,
    );
  }

  @Get('standalone/access')
  @Permissions('crm.view')
  standaloneAccess(@Req() req: AuthRequest) {
    return this.customerCrmService.standaloneAccess(req.user);
  }

  @Get(':customerId/standalone-activities')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.loyalty.view', 'crm.standalone.operate')
  standaloneActivities(@Req() req: AuthRequest, @Param('customerId') customerId: string) {
    return this.customerCrmService.listStandaloneActivities(req.user, customerId);
  }

  @Post(':customerId/standalone-activities')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.loyalty.view', 'crm.standalone.operate')
  recordStandaloneActivity(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Body() body: unknown) {
    return this.customerCrmService.recordStandaloneActivity(req.user, customerId, body);
  }

  @Post(':customerId/standalone-activities/:activityId/void')
  @Permissions('crm.view', 'crm.customer.edit')
  voidStandaloneActivity(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Param('activityId') activityId: string, @Body() body: unknown) {
    return this.customerCrmService.voidStandaloneActivity(req.user, customerId, activityId, body);
  }

  @Post(':customerId/standalone-activities/:activityId/redeem')
  @Permissions('crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.loyalty.view', 'crm.standalone.operate', 'crm.standalone.redeem')
  redeemStandaloneActivity(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Param('activityId') activityId: string, @Body() body: unknown) {
    return this.customerCrmService.redeemStandaloneActivity(req.user, customerId, activityId, body);
  }

  @Post(':customerId/standalone-activities/:activityId/reverse-redemption')
  @Permissions('crm.view', 'crm.customer.edit', 'crm.loyalty.adjust')
  reverseStandaloneRedemption(@Req() req: AuthRequest, @Param('customerId') customerId: string, @Param('activityId') activityId: string, @Body() body: unknown) {
    return this.customerCrmService.redeemStandaloneActivity(req.user, customerId, activityId, body, true);
  }

  @Get(':customerId/audit')
  @Permissions('crm.audit.view')
  @UseGuards(CrmBusinessWideScopeGuard)
  audit(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    return this.customerCrmService.audit(
      req.user.businessId,
      customerId,
    );
  }

  @Get(':customerId')
  @Permissions('crm.view')
  async get(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    const scope = await this.customerCrmService.authorizedCommercialOutletScope(req.user);
    return this.customerCrmService.get(
      req.user.businessId,
      customerId,
      scope,
    );
  }

  @Post()
  @Permissions('crm.customer.create')
  create(
    @Req() req: AuthRequest,
    @Body() dto: CreateCustomerDto,
  ) {
    return this.customerCrmService.create(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Patch(':customerId')
  @Permissions('crm.customer.edit')
  update(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customerCrmService.update(
      req.user.businessId,
      req.user.userId,
      customerId,
      dto,
    );
  }

  @Post(':customerId/archive')
  @Permissions('crm.customer.archive')
  @UseGuards(CrmBusinessWideScopeGuard)
  archiveCustomer(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Body() dto: ArchiveCustomerDto,
  ) {
    return this.customerCrmService.archive(
      req.user.businessId,
      req.user.userId,
      customerId,
      dto.reason,
    );
  }

  @Post(':customerId/restore')
  @Permissions('crm.customer.archive')
  @UseGuards(CrmBusinessWideScopeGuard)
  restoreCustomer(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Body() dto: ArchiveCustomerDto,
  ) {
    return this.customerCrmService.restore(
      req.user.businessId,
      req.user.userId,
      customerId,
      dto.reason,
    );
  }

  @Post('merge/execute')
  @Permissions('crm.customer.merge')
  @UseGuards(CrmBusinessWideScopeGuard)
  merge(
    @Req() req: AuthRequest,
    @Body() dto: MergeCustomerDto,
  ) {
    return this.customerCrmService.merge(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }
}

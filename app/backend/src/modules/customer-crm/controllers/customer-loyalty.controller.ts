import {
  Body,
  ForbiddenException,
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
import { CrmBusinessWideScopeGuard, CrmCheckoutScopeGuard, CrmCheckoutAuthorize } from '../guards/crm-business-wide-scope.guard';
import {
  AdjustLoyaltyPointsDto,
  CommitLoyaltyRedemptionDto,
  LoyaltyReasonDto,
  ReserveLoyaltyRedemptionDto,
} from '../dto/loyalty-action.dto';
import { UpdateLoyaltyProgramDto } from '../dto/update-loyalty-program.dto';
import { CustomerLoyaltyService } from '../services/customer-loyalty.service';

type AuthRequest = Request & {
  crmCheckoutAuthorize?: CrmCheckoutAuthorize;
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/loyalty')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
export class CustomerLoyaltyController {
  constructor(private readonly loyaltyService: CustomerLoyaltyService) {}

  @Get('program')
  @Permissions('crm.loyalty.view')
  getProgram(@Req() req: AuthRequest) {
    return this.loyaltyService.getProgram(
      req.user.businessId,
      req.user.userId,
    );
  }

  @Patch('program')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.loyalty.program.manage')
  updateProgram(
    @Req() req: AuthRequest,
    @Body() dto: UpdateLoyaltyProgramDto,
  ) {
    return this.loyaltyService.updateProgram(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Post('invoices/:taxInvoiceId/earn')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.loyalty.earn')
  earnFromInvoice(
    @Req() req: AuthRequest,
    @Param('taxInvoiceId') taxInvoiceId: string,
  ) {
    return this.loyaltyService.awardInvoice(
      req.user.businessId,
      req.user.userId,
      taxInvoiceId,
    );
  }

  @Post('invoices/:taxInvoiceId/reverse')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.loyalty.reverse')
  reverseInvoiceEarn(
    @Req() req: AuthRequest,
    @Param('taxInvoiceId') taxInvoiceId: string,
    @Body() dto: LoyaltyReasonDto,
  ) {
    return this.loyaltyService.reverseInvoiceAward(
      req.user.businessId,
      req.user.userId,
      taxInvoiceId,
      dto.reason,
    );
  }

  @Get('customers/:customerId')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.loyalty.view')
  customerSummary(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Query('orderId') orderId?: string,
  ) {
    if (orderId !== undefined && !req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.loyaltyService.getCustomerSummary(
      req.user.businessId, customerId, orderId, req.crmCheckoutAuthorize,
    );
  }

  @Get('customers/:customerId/transactions')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.loyalty.view')
  transactions(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    return this.loyaltyService.getTransactions(
      req.user.businessId,
      customerId,
    );
  }

  @Post('customers/:customerId/adjust')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.loyalty.adjust')
  adjust(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Body() dto: AdjustLoyaltyPointsDto,
  ) {
    return this.loyaltyService.adjustPoints(
      req.user.businessId,
      req.user.userId,
      customerId,
      dto,
    );
  }

  @Post('customers/:customerId/redemptions/reserve')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.loyalty.redeem')
  reserve(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Body() dto: ReserveLoyaltyRedemptionDto,
  ) {
    if (!req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.loyaltyService.reserveRedemption(
      req.user.businessId,
      req.user.userId,
      customerId,
      dto, req.crmCheckoutAuthorize,
    );
  }

  @Post('redemptions/:redemptionId/cancel')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.loyalty.redeem')
  cancel(
    @Req() req: AuthRequest,
    @Param('redemptionId') redemptionId: string,
    @Body() dto: LoyaltyReasonDto,
  ) {
    if (!req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.loyaltyService.cancelRedemption(
      req.user.businessId,
      req.user.userId,
      redemptionId,
      dto.reason, req.crmCheckoutAuthorize,
    );
  }

  @Post('redemptions/:redemptionId/commit')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.loyalty.redeem')
  commit(
    @Req() req: AuthRequest,
    @Param('redemptionId') redemptionId: string,
    @Body() dto: CommitLoyaltyRedemptionDto,
  ) {
    if (!req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.loyaltyService.commitRedemption(
      req.user.businessId,
      req.user.userId,
      redemptionId,
      dto.taxInvoiceId, req.crmCheckoutAuthorize,
    );
  }

  @Get('audit')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.loyalty.audit.view')
  audit(
    @Req() req: AuthRequest,
    @Query('customerId') customerId?: string,
  ) {
    return this.loyaltyService.getAudit(
      req.user.businessId,
      customerId,
    );
  }
}

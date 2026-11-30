import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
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
import { CrmBusinessWideScopeGuard } from '../guards/crm-business-wide-scope.guard';
import {
  CreateCustomerSegmentDto,
  CustomerSegmentQueryDto,
  CustomerSegmentReasonDto,
  ReplaceCustomerSegmentMembersDto,
  UpdateCustomerSegmentDto,
} from '../dto/customer-segment.dto';
import { CustomerSegmentsService } from '../services/customer-segments.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/segments')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard, CrmBusinessWideScopeGuard)
export class CustomerSegmentsController {
  constructor(
    private readonly segmentsService: CustomerSegmentsService,
  ) {}

  @Get()
  @Permissions('crm.segment.view')
  list(
    @Req() req: AuthRequest,
    @Query() query: CustomerSegmentQueryDto,
  ) {
    return this.segmentsService.list(
      req.user.businessId,
      query.status,
    );
  }

  @Get(':segmentId')
  @Permissions('crm.segment.view')
  get(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
  ) {
    return this.segmentsService.get(
      req.user.businessId,
      segmentId,
    );
  }

  @Post()
  @Permissions('crm.segment.manage')
  create(
    @Req() req: AuthRequest,
    @Body() dto: CreateCustomerSegmentDto,
  ) {
    return this.segmentsService.create(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Patch(':segmentId')
  @Permissions('crm.segment.manage')
  update(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
    @Body() dto: UpdateCustomerSegmentDto,
  ) {
    return this.segmentsService.update(
      req.user.businessId,
      req.user.userId,
      segmentId,
      dto,
    );
  }

  @Put(':segmentId/members')
  @Permissions('crm.segment.manage')
  replaceMembers(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
    @Body() dto: ReplaceCustomerSegmentMembersDto,
  ) {
    return this.segmentsService.replaceMembers(
      req.user.businessId,
      req.user.userId,
      segmentId,
      dto.customerIds,
    );
  }

  @Get(':segmentId/preview')
  @Permissions('crm.segment.view')
  preview(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
  ) {
    return this.segmentsService.preview(
      req.user.businessId,
      segmentId,
    );
  }

  @Post(':segmentId/archive')
  @Permissions('crm.segment.manage')
  archive(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
    @Body() dto: CustomerSegmentReasonDto,
  ) {
    return this.segmentsService.archive(
      req.user.businessId,
      req.user.userId,
      segmentId,
      dto.reason,
    );
  }

  @Post(':segmentId/restore')
  @Permissions('crm.segment.manage')
  restore(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
    @Body() dto: CustomerSegmentReasonDto,
  ) {
    return this.segmentsService.restore(
      req.user.businessId,
      req.user.userId,
      segmentId,
      dto.reason,
    );
  }

  @Get(':segmentId/audit')
  @Permissions('crm.segment.view')
  audit(
    @Req() req: AuthRequest,
    @Param('segmentId') segmentId: string,
  ) {
    return this.segmentsService.audit(
      req.user.businessId,
      segmentId,
    );
  }
}

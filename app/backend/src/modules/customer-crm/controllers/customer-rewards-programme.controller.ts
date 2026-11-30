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
  CreateRewardProgrammeDto,
  DuplicateRewardProgrammeDto,
  RewardProgrammeReasonDto,
  UpdateRewardProgrammeDefinitionDto,
  UpdateRewardProgrammeDto,
} from '../dto/reward-programme.dto';
import { CustomerRewardsProgrammeService } from '../services/customer-rewards-programme.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/rewards/programmes')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard, CrmBusinessWideScopeGuard)
export class CustomerRewardsProgrammeController {
  constructor(
    private readonly rewardsProgrammeService: CustomerRewardsProgrammeService,
  ) {}

  @Get('capabilities')
  @Permissions('crm.rewards.programme.view')
  capabilities() {
    return this.rewardsProgrammeService.capabilities();
  }

  @Get('catalogue')
  @Permissions('crm.rewards.programme.view')
  catalogue(@Req() req: AuthRequest) {
    return this.rewardsProgrammeService.catalogue(req.user.businessId);
  }

  @Get()
  @Permissions('crm.rewards.programme.view')
  list(@Req() req: AuthRequest) {
    return this.rewardsProgrammeService.list(req.user.businessId);
  }

  @Post()
  @Permissions('crm.rewards.programme.manage')
  create(@Req() req: AuthRequest, @Body() dto: CreateRewardProgrammeDto) {
    return this.rewardsProgrammeService.create(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Get(':programmeId')
  @Permissions('crm.rewards.programme.view')
  get(@Req() req: AuthRequest, @Param('programmeId') programmeId: string) {
    return this.rewardsProgrammeService.get(req.user.businessId, programmeId);
  }

  @Patch(':programmeId')
  @Permissions('crm.rewards.programme.manage')
  updateIdentity(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: UpdateRewardProgrammeDto,
  ) {
    return this.rewardsProgrammeService.updateIdentity(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto,
    );
  }

  @Patch(':programmeId/definition')
  @Permissions('crm.rewards.programme.manage')
  updateDefinition(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: UpdateRewardProgrammeDefinitionDto,
  ) {
    return this.rewardsProgrammeService.updateDefinition(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto,
    );
  }

  @Post(':programmeId/duplicate')
  @Permissions('crm.rewards.programme.manage')
  duplicate(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: DuplicateRewardProgrammeDto,
  ) {
    return this.rewardsProgrammeService.duplicate(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto,
    );
  }

  @Post(':programmeId/activate')
  @Permissions('crm.rewards.programme.manage')
  activate(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: RewardProgrammeReasonDto,
  ) {
    return this.rewardsProgrammeService.activate(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto.reason,
    );
  }

  @Post(':programmeId/pause')
  @Permissions('crm.rewards.programme.manage')
  pause(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: RewardProgrammeReasonDto,
  ) {
    return this.rewardsProgrammeService.pause(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto.reason,
    );
  }

  @Post(':programmeId/resume')
  @Permissions('crm.rewards.programme.manage')
  resume(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: RewardProgrammeReasonDto,
  ) {
    return this.rewardsProgrammeService.resume(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto.reason,
    );
  }

  @Post(':programmeId/end')
  @Permissions('crm.rewards.programme.manage')
  end(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: RewardProgrammeReasonDto,
  ) {
    return this.rewardsProgrammeService.end(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto.reason,
    );
  }

  @Post(':programmeId/archive')
  @Permissions('crm.rewards.programme.manage')
  archive(
    @Req() req: AuthRequest,
    @Param('programmeId') programmeId: string,
    @Body() dto: RewardProgrammeReasonDto,
  ) {
    return this.rewardsProgrammeService.archive(
      req.user.businessId,
      req.user.userId,
      programmeId,
      dto.reason,
    );
  }

  @Get(':programmeId/audit')
  @Permissions('crm.rewards.audit.view')
  audit(@Req() req: AuthRequest, @Param('programmeId') programmeId: string) {
    return this.rewardsProgrammeService.audit(req.user.businessId, programmeId);
  }
}

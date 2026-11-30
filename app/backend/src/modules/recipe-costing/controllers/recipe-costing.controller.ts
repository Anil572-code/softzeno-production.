import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { PlatformModuleKey } from '@prisma/client';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { OutletsService } from '../../outlets/services/outlets.service';
import { AdoptMenuItemFromOutletDto } from '../../menu/dto/save-menu-item-editor.dto';
import {
  ApplyRecipeCostingExchangeDto,
  CreateRecipeCostingRecipeDto,
  CreateRecipeCostingVersionDto,
  DeactivateRecipeManualCostOverrideDto,
  RecipeCostingActionDto,
  RecipeCostingActivateDto,
  RecipeCostingApproveDto,
  RecipeCostingRecipeActionDto,
  RunRecipeCostAnalysisDto,
  SaveRecipeCostingExchangeDraftDto,
  UpsertRecipeManualCostOverrideDto,
  UpdateRecipeCostingVersionDto,
  UpdateRecipeCostingPolicyDto,
} from '../dto/recipe-costing.dto';
import { RecipeCostingService } from '../services/recipe-costing.service';

type AuthRequest = Request & {
  softzenoEffectivePermissions?: string[];
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('recipe-costing')
@ModuleEntitlement(PlatformModuleKey.INVENTORY)
@UseGuards(JwtAuthGuard, ModuleEntitlementGuard, PermissionsGuard)
@Permissions('inventory.view')
export class RecipeCostingController {
  constructor(
    private readonly costing: RecipeCostingService,
    private readonly outlets: OutletsService,
  ) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      role: req.user.role,
      businessId: req.user.businessId,
      email: req.user.email,
    };
  }

  private requireBusinessManualCostAuthority(req: AuthRequest) {
    // The existing PermissionGuard has already loaded effective grants
    // for this request's authorized work context. Business-wide manual
    // cost assumptions require the stronger existing analyze permission.
    if (!hasPermission(req.softzenoEffectivePermissions, 'inventory.costing.analyze')) {
      throw new ForbiddenException(
        'Business-wide manual cost authority requires Cost Analysis permission',
      );
    }
  }

  private headerValue(value: string | string[] | undefined) {
    return Array.isArray(value) ? String(value[0] ?? '').trim() : String(value ?? '').trim();
  }

  private async authoritativeCurrentContext(req: AuthRequest) {
    const requestedOutletId =
      this.headerValue(req.headers['x-softzeno-outlet-id']) ||
      this.headerValue(req.headers['x-outlet-id']);
    if (!requestedOutletId) {
      throw new ForbiddenException('An authorized current outlet is required');
    }

    const context = await this.outlets.getCurrentContext(req.user as any, {
      outletId: requestedOutletId,
    });
    const selectedOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    if (
      !selectedOutletId ||
      selectedOutletId !== requestedOutletId ||
      context?.selection?.adjusted
    ) {
      throw new ForbiddenException(
        'Requested outlet does not match the backend-authorized work context',
      );
    }
    return context;
  }

  private async authoritativeCurrentOutlet(req: AuthRequest) {
    const context = await this.authoritativeCurrentContext(req);
    return {
      id: String(context?.selectedOutlet?.id ?? '').trim(),
      name: String(context?.selectedOutlet?.name ?? 'Current outlet'),
    };
  }

  private authorizedSourceOutletIds(context: any, currentOutletId: string) {
    return (Array.isArray(context?.outlets) ? context.outlets : [])
      .map((outlet: any) => String(outlet?.id ?? '').trim())
      .filter((id: string) => id && id !== currentOutletId);
  }

  private async operationalOutletId(
    req: AuthRequest,
    requestedOutletId?: string | null,
  ) {
    const current = await this.authoritativeCurrentOutlet(req);
    const target = String(requestedOutletId ?? '').trim();
    if (target && target !== current.id) {
      throw new ForbiddenException(
        'Cross-outlet Recipe/Costing operation is not allowed from the current work context',
      );
    }
    return current.id;
  }

  @Get('lookups')
  @Permissions('inventory.costing.view')
  async lookups(@Req() req: AuthRequest) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.lookups(req.user.businessId, outletId);
  }

  @Get('governance/policy')
  @Permissions('inventory.costing.view')
  governancePolicy(@Req() req: AuthRequest) {
    return this.costing.governancePolicy(req.user.businessId);
  }

  @Patch('governance/policy')
  @Permissions('inventory.recipe.manage')
  updateGovernancePolicy(
    @Req() req: AuthRequest,
    @Body() dto: UpdateRecipeCostingPolicyDto,
  ) {
    return this.costing.updateGovernancePolicy(this.actor(req), dto);
  }

  @Get('recipes')
  @Permissions('inventory.costing.view')
  async list(@Req() req: AuthRequest) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.list(req.user.businessId, { scope: 'OUTLET', outletId });
  }

  @Get('recipes/outlet-reuse/catalog')
  @Permissions('inventory.recipe.manage', 'menu.item.manage', 'menu.outlets.manage')
  async outletReuseCatalog(
    @Req() req: AuthRequest,
    @Query('sourceOutletId') sourceOutletId?: string,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.outletReuseCatalog(
      this.actor(req),
      currentOutletId,
      sourceOutletId,
      allowedSourceOutletIds,
    );
  }

  @Get('recipes/outlet-exchange/catalog')
  @Permissions('inventory.recipe.manage')
  async outletExchangeCatalog(
    @Req() req: AuthRequest,
    @Query('sourceOutletId') sourceOutletId?: string,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.outletExchangeCatalog(
      this.actor(req),
      currentOutletId,
      sourceOutletId,
      allowedSourceOutletIds,
    );
  }

  @Get('recipes/:id/outlet-exchange/plan')
  @Permissions('inventory.recipe.manage')
  async outletExchangePlan(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Query('sourceOutletId') sourceOutletId?: string,
    @Query('sourceVersionId') sourceVersionId?: string,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.outletExchangePlan(
      this.actor(req),
      currentOutletId,
      id,
      sourceOutletId,
      sourceVersionId,
      allowedSourceOutletIds,
    );
  }

  @Post('recipes/:id/outlet-exchange/draft')
  @Permissions('inventory.recipe.manage')
  async saveOutletExchangeDraft(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: SaveRecipeCostingExchangeDraftDto,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.saveOutletExchangeDraft(
      this.actor(req),
      currentOutletId,
      id,
      dto,
      allowedSourceOutletIds,
    );
  }

  @Post('recipes/:id/outlet-exchange/create-draft')
  @Permissions('inventory.recipe.manage')
  async createOutletDraftFromExchange(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: SaveRecipeCostingExchangeDraftDto,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.createOutletDraftFromExchange(
      this.actor(req),
      currentOutletId,
      id,
      dto,
      allowedSourceOutletIds,
    );
  }

  @Post('recipes/:id/outlet-exchange/apply')
  @Permissions('inventory.recipe.manage')
  async applyOutletExchange(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ApplyRecipeCostingExchangeDto,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.applyOutletExchange(
      this.actor(req),
      currentOutletId,
      id,
      dto,
      allowedSourceOutletIds,
    );
  }

  @Post('recipes/:id/use-in-current-outlet')
  @Permissions('inventory.recipe.manage', 'menu.item.manage', 'menu.outlets.manage')
  async useRecipeInCurrentOutlet(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AdoptMenuItemFromOutletDto,
  ) {
    const context = await this.authoritativeCurrentContext(req);
    const currentOutletId = String(context?.selectedOutlet?.id ?? '').trim();
    const allowedSourceOutletIds = this.authorizedSourceOutletIds(
      context,
      currentOutletId,
    );
    return this.costing.useRecipeInCurrentOutlet(
      this.actor(req),
      currentOutletId,
      id,
      dto,
      allowedSourceOutletIds,
    );
  }

  @Get('recipes/:id')
  @Permissions('inventory.costing.view')
  async detail(@Req() req: AuthRequest, @Param('id') id: string) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.detail(req.user.businessId, id, { outletId });
  }

  @Post('recipes')
  @Permissions('inventory.recipe.manage')
  async create(@Req() req: AuthRequest, @Body() dto: CreateRecipeCostingRecipeDto) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.createRecipe(this.actor(req), dto, outletId);
  }

  @Post('recipes/:id/versions')
  @Permissions('inventory.recipe.manage')
  async createVersion(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateRecipeCostingVersionDto,
  ) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertRecipeOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.createVersion(this.actor(req), id, dto, outletId);
  }

  @Patch('versions/:id')
  @Permissions('inventory.recipe.manage')
  async updateVersion(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateRecipeCostingVersionDto,
  ) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.updateVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/submit')
  @Permissions('inventory.recipe.manage')
  async submit(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.submitVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/approve')
  @Permissions('inventory.recipe.approve')
  async approve(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingApproveDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.approveVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/reject')
  @Permissions('inventory.recipe.approve')
  async reject(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.rejectVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/withdraw')
  @Permissions('inventory.recipe.manage')
  async withdraw(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.withdrawVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/cancel')
  @Permissions('inventory.recipe.manage')
  async cancelVersion(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.cancelVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/cancel-scheduled')
  @Permissions('inventory.recipe.approve')
  async cancelScheduledVersion(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.cancelScheduledVersion(this.actor(req), id, dto, outletId);
  }

  @Post('versions/:id/activate')
  @Permissions('inventory.recipe.approve')
  async activateVersion(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingActivateDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.activateScheduledVersion(this.actor(req), id, dto, outletId);
  }

  @Post('recipes/:id/archive')
  @Permissions('inventory.recipe.manage')
  async archiveRecipe(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingRecipeActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertRecipeOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.archiveRecipe(this.actor(req), id, dto, outletId);
  }

  @Post('recipes/:id/restore')
  @Permissions('inventory.recipe.manage')
  async restoreRecipe(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecipeCostingRecipeActionDto) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertRecipeOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.restoreRecipe(this.actor(req), id, dto, outletId);
  }

  @Get('versions/:id/cost-preview')
  @Permissions('inventory.costing.view')
  async preview(@Req() req: AuthRequest, @Param('id') id: string) {
    const outletId = await this.operationalOutletId(req);
    await this.costing.assertVersionOutletAuthority(req.user.businessId, id, outletId);
    return this.costing.previewCost(req.user.businessId, id, {
      scope: 'OUTLET',
      outletId,
    });
  }

  @Get('versions/:id/business-cost-preview')
  @Permissions('inventory.costing.analyze')
  businessPreview(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.costing.previewCost(req.user.businessId, id, { scope: 'BUSINESS' });
  }

  @Get('cost-authority/manual-overrides')
  @Permissions('inventory.costing.view')
  async manualCostOverrides(
    @Req() req: AuthRequest,
    @Query('scope') scope?: string,
    @Query('outletId') outletId?: string,
  ) {
    if (String(scope ?? '').toUpperCase() === 'BUSINESS') {
      this.requireBusinessManualCostAuthority(req);
      return this.costing.manualCostOverrides(req.user.businessId);
    }
    const authorizedOutletId = await this.operationalOutletId(req, outletId);
    return this.costing.manualCostOverrides(req.user.businessId, authorizedOutletId);
  }

  @Post('cost-authority/manual-overrides')
  @Permissions('inventory.recipe.manage')
  async upsertManualCostOverride(
    @Req() req: AuthRequest,
    @Body() dto: UpsertRecipeManualCostOverrideDto,
  ) {
    const requestedOutletId = String(dto.outletId ?? '').trim();
    if (!requestedOutletId) {
      this.requireBusinessManualCostAuthority(req);
    }
    const authorizedOutletId = requestedOutletId
      ? await this.operationalOutletId(req, requestedOutletId)
      : null;
    return this.costing.upsertManualCostOverride(
      this.actor(req),
      dto,
      authorizedOutletId,
    );
  }

  @Post('cost-authority/manual-overrides/:id/deactivate')
  @Permissions('inventory.recipe.manage')
  async deactivateManualCostOverride(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: DeactivateRecipeManualCostOverrideDto,
  ) {
    const authorizedOutletId = await this.operationalOutletId(req);
    return this.costing.deactivateManualCostOverride(
      this.actor(req),
      id,
      dto,
      authorizedOutletId,
      hasPermission(req.softzenoEffectivePermissions, 'inventory.costing.analyze'),
    );
  }

  @Get('recipes/:id/cost-history')
  @Permissions('inventory.costing.view')
  async history(@Req() req: AuthRequest, @Param('id') id: string) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.costHistory(req.user.businessId, id, {
      scope: 'OUTLET',
      outletId,
    });
  }

  @Get('recipes/:id/business-cost-history')
  @Permissions('inventory.costing.analyze')
  businessHistory(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.costing.costHistory(req.user.businessId, id, { scope: 'BUSINESS' });
  }

  @Get('audit/events')
  @Permissions('inventory.audit.view')
  async audit(@Req() req: AuthRequest) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.audit(req.user.businessId, {
      scope: 'OUTLET',
      outletId,
    });
  }

  @Get('audit/business-events')
  @Permissions('inventory.costing.analyze')
  businessAudit(@Req() req: AuthRequest) {
    return this.costing.audit(req.user.businessId, { scope: 'BUSINESS' });
  }

  @Post('analysis/runs')
  @Permissions('inventory.costing.analyze')
  async runAnalysis(@Req() req: AuthRequest, @Body() dto: RunRecipeCostAnalysisDto) {
    if (dto.outletId) {
      await this.operationalOutletId(req, dto.outletId);
    }
    return this.costing.runAnalysis(this.actor(req), dto);
  }

  @Get('analysis/runs')
  @Permissions('inventory.costing.analyze')
  async analysisRuns(
    @Req() req: AuthRequest,
    @Query('scope') scope?: string,
  ) {
    if (String(scope ?? '').toUpperCase() === 'BUSINESS') {
      return this.costing.analysisRuns(req.user.businessId, null);
    }
    const outletId = await this.operationalOutletId(req);
    return this.costing.analysisRuns(req.user.businessId, outletId);
  }

  // Separate paginated history contract; preserve the existing runs API for older callers.
  @Get('analysis/runs/page')
  @Permissions('inventory.costing.analyze')
  async analysisRunsPage(
    @Req() req: AuthRequest,
    @Query('page') rawPage?: string,
    @Query('pageSize') rawPageSize?: string,
  ) {
    const page = Number(rawPage ?? '1');
    const pageSize = Number(rawPageSize ?? '25');
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new BadRequestException('Page must be positive and pageSize must be between 1 and 100');
    }
    const outletId = await this.operationalOutletId(req);
    return this.costing.analysisRunsPage(req.user.businessId, outletId, page, pageSize);
  }

  @Get('analysis/runs/:id')
  @Permissions('inventory.costing.analyze')
  async analysisRun(@Req() req: AuthRequest, @Param('id') id: string) {
    const outletId = await this.operationalOutletId(req);
    return this.costing.analysisRun(req.user.businessId, id, outletId);
  }
}

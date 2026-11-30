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
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import {
  ActivateAssetOpeningPhysicalOnlyDto,
  AssetDisposalActionDto,
  AssetAvailableForUseDto,
  AssetFinanceLinkActionDto,
  AssetOpeningFinanceActionDto,
  AssetLifecycleActionDto,
  AssetEvidenceActionDto,
  AssetIncidentActionDto,
  AssetOpeningBatchActionDto,
  AssetTransferActionDto,
  AssetVerificationActionDto,
  AssignAssetCustodyDto,
  AssetWarrantyActionDto,
  CancelAssetAcquisitionIntakeDto,
  CancelAssetDto,
  CreateAssetAcquisitionIntakeDto,
  CreateAssetDisposalCaseDto,
  CreateAssetCategoryDto,
  CreateAssetFinanceLinkDto,
  CreateAssetEvidenceDto,
  CreateAssetIncidentDto,
  CreateAssetOpeningBatchDto,
  CreateAssetWarrantyDto,
  CreateAssetDto,
  CreateAssetTransferDto,
  CreateAssetVerificationSessionDto,
  PrepareAssetOpeningFinanceDto,
  RecordAssetVerificationDto,
  ReverseAssetDisposalDto,
  RegisterAssetFromIntakeDto,
  ReleaseAssetCustodyDto,
  VerifyAssetOpeningLineDto,
  UpdateAssetCategoryDto,
  UpdateAssetDraftDto,
} from '../dto/assets.dto';
import { AssetRegistryAuthorityService } from '../services/asset-registry-authority.service';
import { AssetFinanceLinkAdapterService } from '../services/asset-finance-link-adapter.service';
import { AssetOpeningFinanceAuthorityService } from '../services/asset-opening-finance-authority.service';
import { AssetDisposalCoordinationService } from '../services/asset-disposal-coordination.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('assets')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('assets.view')
export class AssetsController {
  constructor(
    private readonly assets: AssetRegistryAuthorityService,
    private readonly financeLinks: AssetFinanceLinkAdapterService,
    private readonly openingFinance: AssetOpeningFinanceAuthorityService,
    private readonly disposals: AssetDisposalCoordinationService,
  ) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      email: req.user.email,
      role: req.user.role,
    };
  }

  private outletId(req: AuthRequest) {
    const raw =
      req.headers['x-softzeno-outlet-id'] ||
      req.headers['x-outlet-id'];

    return Array.isArray(raw) ? raw[0] : raw || null;
  }

  @Get('overview')
  overview(@Req() req: AuthRequest) {
    // The physical register is business-wide. Operational workflows remain
    // outlet-aware through their dedicated endpoints.
    return this.assets.overview(
      req.user.businessId,
      null,
    );
  }

  @Get('categories')
  categories(
    @Req() req: AuthRequest,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.assets.listCategories(
      req.user.businessId,
      includeInactive === 'true',
    );
  }

  @Post('categories')
  @Permissions('assets.category.manage')
  createCategory(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetCategoryDto,
  ) {
    return this.assets.createCategory(
      req.user.businessId,
      this.actor(req),
      dto,
    );
  }

  @Patch('categories/:id')
  @Permissions('assets.category.manage')
  updateCategory(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateAssetCategoryDto,
  ) {
    return this.assets.updateCategory(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }


  @Get('intakes')
  intakes(@Req() req: AuthRequest) {
    return this.assets.listAcquisitionIntakes(
      req.user.businessId,
      this.outletId(req),
    );
  }

  @Post('intakes')
  @Permissions('assets.intake.manage')
  createIntake(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetAcquisitionIntakeDto,
  ) {
    return this.assets.createAcquisitionIntake(
      req.user.businessId,
      this.actor(req),
      {
        ...dto,
        outletId:
          dto.outletId ||
          this.outletId(req) ||
          undefined,
      },
    );
  }

  @Post('intakes/:id/register')
  @Permissions('assets.intake.manage')
  registerIntakeAsset(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: RegisterAssetFromIntakeDto,
  ) {
    return this.assets.registerAssetFromIntake(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('intakes/:id/cancel')
  @Permissions('assets.intake.manage')
  cancelIntake(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CancelAssetAcquisitionIntakeDto,
  ) {
    return this.assets.cancelAcquisitionIntake(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Get()
  list(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
  ) {
    return this.assets.listAssets(req.user.businessId, {
      status,
      categoryId,
      search,
    });
  }

  @Post()
  @Permissions('assets.create')
  create(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetDto,
  ) {
    return this.assets.createAsset(
      req.user.businessId,
      this.actor(req),
      {
        ...dto,
        // Manual registration inherits the authenticated workspace outlet
        // unless an explicit outlet was supplied by an authorized caller.
        outletId:
          dto.outletId ||
          this.outletId(req) ||
          undefined,
      },
    );
  }


  @Get(':id/custody')
  custodyHistory(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.assets.custodyHistory(
      req.user.businessId,
      id,
    );
  }

  @Post(':id/custody/assign')
  @Permissions('assets.custody.manage')
  assignCustody(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssignAssetCustodyDto,
  ) {
    return this.assets.assignCustody(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/custody/release')
  @Permissions('assets.custody.manage')
  releaseCustody(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ReleaseAssetCustodyDto,
  ) {
    return this.assets.releaseCustody(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('transfers/list')
  listTransfers(
    @Req() req: AuthRequest,
    @Query('assetId') assetId?: string,
    @Query('status') status?: string,
  ) {
    return this.assets.listTransfers(
      req.user.businessId,
      {
        assetId,
        status,
        outletId: this.outletId(req),
      },
    );
  }

  @Get('transfers/:transferId')
  getTransfer(
    @Req() req: AuthRequest,
    @Param('transferId') transferId: string,
  ) {
    return this.assets.getTransfer(
      req.user.businessId,
      transferId,
    );
  }

  @Post(':id/transfers')
  @Permissions('assets.transfer.manage')
  createTransfer(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateAssetTransferDto,
  ) {
    return this.assets.createTransfer(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('transfers/:transferId/submit')
  @Permissions('assets.transfer.manage')
  submitTransfer(
    @Req() req: AuthRequest,
    @Param('transferId') transferId: string,
    @Body() dto: AssetTransferActionDto,
  ) {
    return this.assets.submitTransfer(
      req.user.businessId,
      this.actor(req),
      transferId,
      dto,
    );
  }

  @Post('transfers/:transferId/approve')
  @Permissions('assets.transfer.approve')
  approveTransfer(
    @Req() req: AuthRequest,
    @Param('transferId') transferId: string,
    @Body() dto: AssetTransferActionDto,
  ) {
    return this.assets.approveTransfer(
      req.user.businessId,
      this.actor(req),
      transferId,
      dto,
    );
  }

  @Post('transfers/:transferId/dispatch')
  @Permissions('assets.transfer.manage')
  dispatchTransfer(
    @Req() req: AuthRequest,
    @Param('transferId') transferId: string,
    @Body() dto: AssetTransferActionDto,
  ) {
    return this.assets.dispatchTransfer(
      req.user.businessId,
      this.actor(req),
      transferId,
      dto,
    );
  }

  @Post('transfers/:transferId/receive')
  @Permissions('assets.transfer.manage')
  receiveTransfer(
    @Req() req: AuthRequest,
    @Param('transferId') transferId: string,
    @Body() dto: AssetTransferActionDto,
  ) {
    return this.assets.receiveTransfer(
      req.user.businessId,
      this.actor(req),
      transferId,
      dto,
    );
  }

  @Post('transfers/:transferId/cancel')
  @Permissions('assets.transfer.manage')
  cancelTransfer(
    @Req() req: AuthRequest,
    @Param('transferId') transferId: string,
    @Body() dto: AssetTransferActionDto,
  ) {
    return this.assets.cancelTransfer(
      req.user.businessId,
      this.actor(req),
      transferId,
      dto,
    );
  }


  @Get('verification-sessions')
  listVerificationSessions(@Req() req: AuthRequest) {
    return this.assets.listVerificationSessions(
      req.user.businessId,
      this.outletId(req),
    );
  }

  @Post('verification-sessions')
  @Permissions('assets.verification.manage')
  createVerificationSession(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetVerificationSessionDto,
  ) {
    return this.assets.createVerificationSession(
      req.user.businessId,
      this.actor(req),
      dto,
    );
  }

  @Post('verification-sessions/:sessionId/start')
  @Permissions('assets.verification.manage')
  startVerificationSession(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
    @Body() dto: AssetVerificationActionDto,
  ) {
    return this.assets.startVerificationSession(
      req.user.businessId,
      this.actor(req),
      sessionId,
      dto,
    );
  }

  @Post('verification-sessions/:sessionId/assets/:assetId/record')
  @Permissions('assets.verification.manage')
  recordVerification(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
    @Param('assetId') assetId: string,
    @Body() dto: RecordAssetVerificationDto,
  ) {
    return this.assets.recordVerification(
      req.user.businessId,
      this.actor(req),
      sessionId,
      assetId,
      dto,
    );
  }

  @Post('verification-sessions/:sessionId/submit')
  @Permissions('assets.verification.manage')
  submitVerificationSession(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
    @Body() dto: AssetVerificationActionDto,
  ) {
    return this.assets.submitVerificationSession(
      req.user.businessId,
      this.actor(req),
      sessionId,
      dto,
    );
  }

  @Post('verification-sessions/:sessionId/complete')
  @Permissions('assets.verification.approve')
  completeVerificationSession(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
    @Body() dto: AssetVerificationActionDto,
  ) {
    return this.assets.completeVerificationSession(
      req.user.businessId,
      this.actor(req),
      sessionId,
      dto,
    );
  }

  @Post('verification-sessions/:sessionId/cancel')
  @Permissions('assets.verification.manage')
  cancelVerificationSession(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
    @Body() dto: AssetVerificationActionDto,
  ) {
    return this.assets.cancelVerificationSession(
      req.user.businessId,
      this.actor(req),
      sessionId,
      dto,
    );
  }

  @Get('incidents')
  listIncidents(
    @Req() req: AuthRequest,
    @Query('assetId') assetId?: string,
  ) {
    return this.assets.listIncidents(
      req.user.businessId,
      assetId,
    );
  }

  @Post('incidents')
  @Permissions('assets.incident.manage')
  createIncident(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetIncidentDto,
  ) {
    return this.assets.createIncident(
      req.user.businessId,
      this.actor(req),
      dto,
    );
  }

  @Post('incidents/:incidentId/review')
  @Permissions('assets.incident.manage')
  reviewIncident(
    @Req() req: AuthRequest,
    @Param('incidentId') incidentId: string,
    @Body() dto: AssetIncidentActionDto,
  ) {
    return this.assets.reviewIncident(
      req.user.businessId,
      this.actor(req),
      incidentId,
      dto,
    );
  }

  @Post('incidents/:incidentId/resolve')
  @Permissions('assets.incident.resolve')
  resolveIncident(
    @Req() req: AuthRequest,
    @Param('incidentId') incidentId: string,
    @Body() dto: AssetIncidentActionDto,
  ) {
    return this.assets.resolveIncident(
      req.user.businessId,
      this.actor(req),
      incidentId,
      dto,
    );
  }

  @Post('incidents/:incidentId/cancel')
  @Permissions('assets.incident.manage')
  cancelIncident(
    @Req() req: AuthRequest,
    @Param('incidentId') incidentId: string,
    @Body() dto: AssetIncidentActionDto,
  ) {
    return this.assets.cancelIncident(
      req.user.businessId,
      this.actor(req),
      incidentId,
      dto,
    );
  }


  @Get(':id/warranties')
  listWarranties(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.assets.listWarranties(
      req.user.businessId,
      id,
    );
  }

  @Post(':id/warranties')
  @Permissions('assets.warranty.manage')
  registerWarranty(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateAssetWarrantyDto,
  ) {
    return this.assets.registerWarranty(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('warranties/:warrantyId/void')
  @Permissions('assets.warranty.manage')
  voidWarranty(
    @Req() req: AuthRequest,
    @Param('warrantyId') warrantyId: string,
    @Body() dto: AssetWarrantyActionDto,
  ) {
    return this.assets.voidWarranty(
      req.user.businessId,
      this.actor(req),
      warrantyId,
      dto,
    );
  }

  @Get('evidence')
  listEvidence(
    @Req() req: AuthRequest,
    @Query('assetId') assetId?: string,
    @Query('entityType') entityType?: any,
    @Query('entityId') entityId?: string,
  ) {
    return this.assets.listEvidence(
      req.user.businessId,
      {
        assetId,
        entityType,
        entityId,
      },
    );
  }

  @Post('evidence')
  @Permissions('assets.evidence.manage')
  registerEvidence(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetEvidenceDto,
  ) {
    return this.assets.registerEvidence(
      req.user.businessId,
      this.actor(req),
      dto,
    );
  }

  @Post('evidence/:evidenceId/void')
  @Permissions('assets.evidence.manage')
  voidEvidence(
    @Req() req: AuthRequest,
    @Param('evidenceId') evidenceId: string,
    @Body() dto: AssetEvidenceActionDto,
  ) {
    return this.assets.voidEvidence(
      req.user.businessId,
      this.actor(req),
      evidenceId,
      dto,
    );
  }

  @Get('opening-batches')
  listOpeningBatches(
    @Req() req: AuthRequest,
  ) {
    return this.assets.listOpeningBatches(
      req.user.businessId,
      this.outletId(req),
    );
  }

  @Get('opening-batches/:batchId')
  getOpeningBatch(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
  ) {
    return this.assets.getOpeningBatch(
      req.user.businessId,
      batchId,
    );
  }

  @Post('opening-batches')
  @Permissions('assets.opening.manage')
  createOpeningBatch(
    @Req() req: AuthRequest,
    @Body() dto: CreateAssetOpeningBatchDto,
  ) {
    return this.assets.createOpeningBatch(
      req.user.businessId,
      this.actor(req),
      dto,
    );
  }

  @Post('opening-batches/:batchId/start-verification')
  @Permissions('assets.opening.verify')
  startOpeningVerification(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Body() dto: AssetOpeningBatchActionDto,
  ) {
    return this.assets.startOpeningVerification(
      req.user.businessId,
      this.actor(req),
      batchId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/lines/:lineId/verify')
  @Permissions('assets.opening.verify')
  verifyOpeningLine(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Param('lineId') lineId: string,
    @Body() dto: VerifyAssetOpeningLineDto,
  ) {
    return this.assets.verifyOpeningLine(
      req.user.businessId,
      this.actor(req),
      batchId,
      lineId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/complete-verification')
  @Permissions('assets.opening.verify')
  completeOpeningPhysicalVerification(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Body() dto: AssetOpeningBatchActionDto,
  ) {
    return this.assets.completeOpeningPhysicalVerification(
      req.user.businessId,
      this.actor(req),
      batchId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/cancel')
  @Permissions('assets.opening.manage')
  cancelOpeningBatch(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Body() dto: AssetOpeningBatchActionDto,
  ) {
    return this.assets.cancelOpeningBatch(
      req.user.businessId,
      this.actor(req),
      batchId,
      dto,
    );
  }


  @Get('opening-batches/:batchId/finance-status')
  openingFinanceStatus(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Query('lineId') lineId?: string,
  ) {
    return this.openingFinance.status(
      req.user.businessId,
      batchId,
      lineId,
    );
  }

  @Post('opening-batches/:batchId/lines/:lineId/finance/prepare')
  @Permissions('assets.opening.finance.prepare')
  prepareOpeningFinance(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Param('lineId') lineId: string,
    @Body() dto: PrepareAssetOpeningFinanceDto,
  ) {
    return this.openingFinance.prepare(
      req.user.businessId,
      this.actor(req),
      batchId,
      lineId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/lines/:lineId/finance/finalize')
  @Permissions('assets.opening.finance.finalize')
  finalizeOpeningFinance(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Param('lineId') lineId: string,
    @Body() dto: AssetOpeningFinanceActionDto,
  ) {
    return this.openingFinance.finalize(
      req.user.businessId,
      this.actor(req),
      batchId,
      lineId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/lines/:lineId/finance/cancel')
  @Permissions('assets.opening.finance.prepare')
  cancelOpeningFinance(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Param('lineId') lineId: string,
    @Body() dto: AssetOpeningFinanceActionDto,
  ) {
    return this.openingFinance.cancel(
      req.user.businessId,
      this.actor(req),
      batchId,
      lineId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/lines/:lineId/finance/reverse')
  @Permissions('assets.opening.finance.reverse')
  reverseOpeningFinance(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Param('lineId') lineId: string,
    @Body() dto: AssetOpeningFinanceActionDto,
  ) {
    return this.openingFinance.reverse(
      req.user.businessId,
      this.actor(req),
      batchId,
      lineId,
      dto,
    );
  }

  @Post('opening-batches/:batchId/lines/:lineId/activate-physical-only')
  @Permissions('assets.opening.activate')
  activateOpeningPhysicalOnly(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Param('lineId') lineId: string,
    @Body() dto: ActivateAssetOpeningPhysicalOnlyDto,
  ) {
    return this.openingFinance.activatePhysicalOnly(
      req.user.businessId,
      this.actor(req),
      batchId,
      lineId,
      dto,
    );
  }



  @Get('disposals')
  disposalCases(
    @Req() req: AuthRequest,
    @Query('assetId') assetId?: string,
  ) {
    return this.disposals.list(req.user.businessId, assetId);
  }

  @Get(':id/disposal')
  disposalStatus(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.disposals.status(req.user.businessId, id);
  }

  @Post(':id/disposal')
  @Permissions('assets.disposal.manage')
  createDisposal(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateAssetDisposalCaseDto,
  ) {
    return this.disposals.create(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('disposals/:caseId/submit')
  @Permissions('assets.disposal.manage')
  submitDisposal(
    @Req() req: AuthRequest,
    @Param('caseId') caseId: string,
    @Body() dto: AssetDisposalActionDto,
  ) {
    return this.disposals.submit(
      req.user.businessId,
      this.actor(req),
      caseId,
      dto,
    );
  }

  @Post('disposals/:caseId/approve')
  @Permissions('assets.disposal.approve')
  approveDisposal(
    @Req() req: AuthRequest,
    @Param('caseId') caseId: string,
    @Body() dto: AssetDisposalActionDto,
  ) {
    return this.disposals.approve(
      req.user.businessId,
      this.actor(req),
      caseId,
      dto,
    );
  }

  @Post('disposals/:caseId/finalize')
  @Permissions('assets.disposal.finalize')
  finalizeDisposal(
    @Req() req: AuthRequest,
    @Param('caseId') caseId: string,
    @Body() dto: AssetDisposalActionDto,
  ) {
    return this.disposals.finalize(
      req.user.businessId,
      this.actor(req),
      caseId,
      dto,
    );
  }

  @Post('disposals/:caseId/cancel')
  @Permissions('assets.disposal.manage')
  cancelDisposalCase(
    @Req() req: AuthRequest,
    @Param('caseId') caseId: string,
    @Body() dto: AssetDisposalActionDto,
  ) {
    return this.disposals.cancel(
      req.user.businessId,
      this.actor(req),
      caseId,
      dto,
    );
  }

  @Post('disposals/:caseId/reverse')
  @Permissions('assets.disposal.reverse')
  reverseDisposalCase(
    @Req() req: AuthRequest,
    @Param('caseId') caseId: string,
    @Body() dto: ReverseAssetDisposalDto,
  ) {
    return this.disposals.reverse(
      req.user.businessId,
      this.actor(req),
      caseId,
      dto,
    );
  }

  @Get(':id/finance-link')
  financeLinkStatus(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.financeLinks.status(
      req.user.businessId,
      id,
    );
  }

  @Get(':id/finance-link/source-lines')
  financeLinkSourceLines(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Query('search') search?: string,
  ) {
    return this.financeLinks.sourceLines(
      req.user.businessId,
      id,
      search,
    );
  }

  @Post(':id/finance-link')
  @Permissions('assets.finance-link.manage')
  createFinanceLink(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateAssetFinanceLinkDto,
  ) {
    return this.financeLinks.createDraftLink(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/finance-link/activate')
  @Permissions('assets.finance-link.activate')
  activateFinanceLink(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssetFinanceLinkActionDto,
  ) {
    return this.financeLinks.activate(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/finance-link/cancel')
  @Permissions('assets.finance-link.manage')
  cancelFinanceLink(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssetFinanceLinkActionDto,
  ) {
    return this.financeLinks.cancel(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Get(':id')
  get(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.assets.getAsset(req.user.businessId, id);
  }

  @Patch(':id')
  @Permissions('assets.edit')
  updateDraft(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateAssetDraftDto,
  ) {
    return this.assets.updateDraft(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/available-for-use')
  @Permissions('assets.activate')
  availableForUse(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssetAvailableForUseDto,
  ) {
    return this.assets.markAvailableForUse(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/activate')
  @Permissions('assets.activate')
  activate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssetLifecycleActionDto,
  ) {
    return this.assets.activate(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/deactivate')
  @Permissions('assets.activate')
  deactivate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssetLifecycleActionDto,
  ) {
    return this.assets.deactivate(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/reactivate')
  @Permissions('assets.activate')
  reactivate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssetLifecycleActionDto,
  ) {
    return this.assets.reactivate(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Post(':id/cancel')
  @Permissions('assets.edit')
  cancel(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CancelAssetDto,
  ) {
    return this.assets.cancel(
      req.user.businessId,
      this.actor(req),
      id,
      dto,
    );
  }

  @Get(':id/audit')
  @Permissions('assets.audit.view')
  audit(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.assets.auditEvents(
      req.user.businessId,
      id,
    );
  }
}

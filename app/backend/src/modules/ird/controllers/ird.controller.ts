import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import {
  IrdCbmsBulkActionDto,
  IrdCbmsLifecycleDto,
  IrdCbmsManualVerificationDto,
  IrdCbmsCredentialConfigureDto,
  IrdCbmsCredentialRemoveDto,
  IrdCbmsTransportEnableDto,
  IrdCbmsTransportDisableDto,
  IrdCbmsTransmitDto,
  IrdCbmsAmbiguousNotReceivedDto,
  IrdEvidenceReportGenerateDto,
  IrdEvidenceReportHistoryQueryDto,
  IrdQueryDto,
  IrdApprovalDecisionDto,
  IrdApprovalSubmissionDto,
  IrdTaxPeriodCreateDto,
  IrdTaxPeriodFileDto,
  IrdTaxPeriodLifecycleDto,
} from "../dto/ird-query.dto";
import { CbmsCredentialVaultService } from "../cbms/cbms-credential-vault.service";
import { CbmsLiveTransportService } from "../cbms/cbms-live-transport.service";
import { IrdService } from "../services/ird.service";

function firstHeaderString(
  value: string | string[] | undefined,
) {
  if (Array.isArray(value)) {
    return value[0]?.trim() || undefined;
  }
  return value?.trim() || undefined;
}

@Controller("ird")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions("ird.view")
export class IrdController {
  constructor(
    private readonly irdService: IrdService,
    private readonly cbmsCredentialVault:
      CbmsCredentialVaultService,
    private readonly cbmsLiveTransport:
      CbmsLiveTransportService,
  ) {}

  private selectedOutletId(req: Request) {
    return (
      firstHeaderString(
        req.headers["x-softzeno-outlet-id"],
      ) ||
      firstHeaderString(
        req.headers["x-outlet-id"],
      )
    );
  }

  @Get("capabilities")
  capabilities(@Req() req: Request) {
    return this.irdService.capabilities(
      req.user as any,
      this.selectedOutletId(req),
    );
  }

  @Get("approval")
  approvalState(@Req() req: Request) {
    return this.irdService.approvalState(
      req.user as any,
    );
  }

  @Post("approval/submission")
  recordApprovalSubmission(
    @Req() req: Request,
    @Body() dto: IrdApprovalSubmissionDto,
  ) {
    return this.irdService.recordApprovalSubmission(
      req.user as any,
      dto,
    );
  }

  @Post("approval/decision")
  recordApprovalDecision(
    @Req() req: Request,
    @Body() dto: IrdApprovalDecisionDto,
  ) {
    return this.irdService.recordApprovalDecision(
      req.user as any,
      dto,
    );
  }

  @Get("tax-periods")
  taxPeriods(@Req() req: Request) {
    return this.irdService.taxPeriods(
      req.user as any,
    );
  }

  @Post("tax-periods")
  createTaxPeriod(
    @Req() req: Request,
    @Body() dto: IrdTaxPeriodCreateDto,
  ) {
    return this.irdService.createTaxPeriod(
      req.user as any,
      dto,
    );
  }

  @Post("tax-periods/:periodId/close")
  closeTaxPeriod(
    @Req() req: Request,
    @Param("periodId") periodId: string,
    @Body() dto: IrdTaxPeriodLifecycleDto,
  ) {
    return this.irdService.closeTaxPeriod(
      req.user as any,
      periodId,
      dto,
    );
  }

  @Post("tax-periods/:periodId/reopen")
  reopenTaxPeriod(
    @Req() req: Request,
    @Param("periodId") periodId: string,
    @Body() dto: IrdTaxPeriodLifecycleDto,
  ) {
    return this.irdService.reopenTaxPeriod(
      req.user as any,
      periodId,
      dto,
    );
  }

  @Post("tax-periods/:periodId/file")
  fileTaxPeriod(
    @Req() req: Request,
    @Param("periodId") periodId: string,
    @Body() dto: IrdTaxPeriodFileDto,
  ) {
    return this.irdService.fileTaxPeriod(
      req.user as any,
      periodId,
      dto,
    );
  }

  @Get("overview")
  overview(
    @Req() req: Request,
    @Query() query: IrdQueryDto,
  ) {
    return this.irdService.overview(
      req.user as any,
      query,
      this.selectedOutletId(req),
    );
  }

  @Get("tax-invoices")
  taxInvoices(
    @Req() req: Request,
    @Query() query: IrdQueryDto,
  ) {
    return this.irdService.taxInvoices(
      req.user as any,
      query,
      this.selectedOutletId(req),
    );
  }

  @Get("cbms-connection")
  cbmsConnection(@Req() req: Request) {
    return this.cbmsCredentialVault.connectionStatus(
      req.user as any,
    );
  }

  @Post("cbms-connection/credentials")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  configureCbmsCredentials(
    @Req() req: Request,
    @Body() dto: IrdCbmsCredentialConfigureDto,
  ) {
    return this.cbmsCredentialVault.configureCredentials(
      req.user as any,
      dto,
    );
  }

  @Post("cbms-connection/credentials/remove")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  removeCbmsCredentials(
    @Req() req: Request,
    @Body() dto: IrdCbmsCredentialRemoveDto,
  ) {
    return this.cbmsCredentialVault.removeCredentials(
      req.user as any,
      dto,
    );
  }

  @Post("cbms-connection/live/enable")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  enableCbmsLiveTransport(
    @Req() req: Request,
    @Body() dto: IrdCbmsTransportEnableDto,
  ) {
    return this.cbmsCredentialVault.enableLiveTransport(
      req.user as any,
      dto,
    );
  }

  @Post("cbms-connection/live/disable")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  disableCbmsLiveTransport(
    @Req() req: Request,
    @Body() dto: IrdCbmsTransportDisableDto,
  ) {
    return this.cbmsCredentialVault.disableLiveTransport(
      req.user as any,
      dto,
    );
  }

  @Post("cbms-queue/:logId/transmit")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  transmitCbmsRecord(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsTransmitDto,
  ) {
    return this.cbmsLiveTransport.transmit(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Post("cbms-queue/:logId/resolve-not-received")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  resolveCbmsNotReceived(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsAmbiguousNotReceivedDto,
  ) {
    return this.cbmsLiveTransport.resolveAmbiguousAsNotReceived(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Get("cbms-queue")
  cbmsQueue(
    @Req() req: Request,
    @Query() query: IrdQueryDto,
  ) {
    return this.irdService.cbmsQueue(
      req.user as any,
      query,
      this.selectedOutletId(req),
    );
  }

  @Get("void-review")
  voidReview(
    @Req() req: Request,
    @Query() query: IrdQueryDto,
  ) {
    return this.irdService.voidReview(
      req.user as any,
      query,
      this.selectedOutletId(req),
    );
  }

  @Post("reports/generate")
  @Permissions(
    "ird.view",
    "ird.export",
  )
  generateEvidenceReport(
    @Req() req: Request,
    @Body() dto: IrdEvidenceReportGenerateDto,
  ) {
    return this.irdService.generateEvidenceReport(
      req.user as any,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Get("reports/history")
  @Permissions(
    "ird.view",
    "ird.export",
  )
  evidenceReportHistory(
    @Req() req: Request,
    @Query() query: IrdEvidenceReportHistoryQueryDto,
  ) {
    return this.irdService.evidenceReportHistory(
      req.user as any,
      query,
      this.selectedOutletId(req),
    );
  }

  @Get("audit-payload/:recordType/:recordId")
  @Permissions(
    "ird.view",
    "ird.auditPayload.view",
  )
  auditPayload(
    @Req() req: Request,
    @Param("recordType") recordType: string,
    @Param("recordId") recordId: string,
  ) {
    return this.irdService.auditPayload(
      req.user as any,
      recordType,
      recordId,
      this.selectedOutletId(req),
    );
  }

  @Post("cbms-queue/bulk")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  bulkCbmsLifecycle(
    @Req() req: Request,
    @Body() dto: IrdCbmsBulkActionDto,
  ) {
    return this.irdService.bulkCbmsLifecycle(
      req.user as any,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Post("cbms-queue/:logId/verify-manually")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  verifyCbmsManually(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsManualVerificationDto,
  ) {
    return this.irdService.verifyCbmsManually(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }

  /**
   * Backward-compatible endpoint. It no longer creates an official SUCCESS
   * state; it records evidence-based MANUALLY_VERIFIED instead.
   */
  @Post("cbms-queue/:logId/mark-success")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  legacyMarkCbmsSuccess(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsManualVerificationDto,
  ) {
    return this.irdService.verifyCbmsManually(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Post("cbms-queue/:logId/mark-failed")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  markCbmsFailed(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsLifecycleDto,
  ) {
    return this.irdService.markCbmsFailed(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Post("cbms-queue/:logId/retry")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  retryCbmsLog(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsLifecycleDto,
  ) {
    return this.irdService.retryCbmsLog(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }

  @Post("cbms-queue/:logId/skip")
  @Permissions(
    "ird.view",
    "ird.cbms.manage",
  )
  skipCbmsLog(
    @Req() req: Request,
    @Param("logId") logId: string,
    @Body() dto: IrdCbmsLifecycleDto,
  ) {
    return this.irdService.skipCbmsLog(
      req.user as any,
      logId,
      dto,
      this.selectedOutletId(req),
    );
  }
}

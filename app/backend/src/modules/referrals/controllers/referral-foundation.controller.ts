import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import {
  ApproveReferralProgrammeDraftDto,
  CreateReferralProgrammeDraftDto,
  CreateReferralProgrammeDto,
  DiscardReferralProgrammeDraftDto,
  PublishReferralProgrammeDraftDto,
  ReferralProgrammeLifecycleDto,
  ReferralProgrammeVersionLifecycleDto,
  ReturnReferralProgrammeDraftDto,
  SaveReferralProgrammeDraftDto,
  SubmitReferralProgrammeDraftDto,
  UpdateReferralProgrammeIdentityDto,
} from "../dto/referral-programme.dto";
import {
  CreateCustomerReferrerDto,
  CreateReferralCodeDto,
  ReferralCodeLifecycleDto,
  ReferrerLifecycleDto,
  UpdateCustomerReferrerDto,
} from "../dto/referrer.dto";
import {
  ReferralActivityQueryDto,
  ReferralCodeQueryDto,
  ReferralProgrammeQueryDto,
  ReferralRecordQueryDto,
  ReferrerQueryDto,
} from "../dto/referral-query.dto";
import { ReferralFoundationService } from "../services/referral-foundation.service";

const PLATFORM_READ_ROLES = ["SUPER_ADMIN", "SUPPORT_ADMIN", "SALES_ADMIN"] as const;
const PLATFORM_OPERATOR_ROLES = ["SUPER_ADMIN", "SALES_ADMIN"] as const;

type PlatformAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string | null;
  };
};

@Controller("admin/referrals")
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReferralFoundationController {
  constructor(private readonly referrals: ReferralFoundationService) {}

  @Get("overview")
  @Roles(...PLATFORM_READ_ROLES)
  getOverview() {
    return this.referrals.getOverview();
  }

  @Get("programmes")
  @Roles(...PLATFORM_READ_ROLES)
  listProgrammes(@Query() query: ReferralProgrammeQueryDto) {
    return this.referrals.listProgrammes(query);
  }

  @Post("programmes")
  @Roles("SUPER_ADMIN")
  createProgramme(
    @Req() req: PlatformAuthRequest,
    @Body() dto: CreateReferralProgrammeDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.createProgramme(req.user, dto, idempotencyKey);
  }

  @Patch("programmes/:programmeId/identity")
  @Roles("SUPER_ADMIN")
  updateProgrammeIdentity(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Body() dto: UpdateReferralProgrammeIdentityDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.updateProgrammeIdentity(req.user, programmeId, dto, idempotencyKey);
  }

  @Get("programmes/:programmeId/drafts")
  @Roles(...PLATFORM_READ_ROLES)
  listProgrammeDrafts(@Param("programmeId") programmeId: string) {
    return this.referrals.listProgrammeDrafts(programmeId);
  }

  @Post("programmes/:programmeId/drafts")
  @Roles("SUPER_ADMIN")
  createProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Body() dto: CreateReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.createProgrammeDraft(req.user, programmeId, dto, idempotencyKey);
  }

  @Get("programmes/:programmeId/drafts/:draftId")
  @Roles(...PLATFORM_READ_ROLES)
  getProgrammeDraft(
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
  ) {
    return this.referrals.getProgrammeDraft(programmeId, draftId);
  }

  @Patch("programmes/:programmeId/drafts/:draftId")
  @Roles("SUPER_ADMIN")
  saveProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
    @Body() dto: SaveReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.saveProgrammeDraft(req.user, programmeId, draftId, dto, idempotencyKey);
  }

  @Get("programmes/:programmeId/drafts/:draftId/preview")
  @Roles(...PLATFORM_READ_ROLES)
  previewProgrammeDraft(
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
  ) {
    return this.referrals.previewProgrammeDraft(programmeId, draftId);
  }

  @Post("programmes/:programmeId/drafts/:draftId/submit")
  @Roles("SUPER_ADMIN")
  submitProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
    @Body() dto: SubmitReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.submitProgrammeDraft(req.user, programmeId, draftId, dto, idempotencyKey);
  }

  @Post("programmes/:programmeId/drafts/:draftId/approve")
  @Roles("SUPER_ADMIN")
  approveProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
    @Body() dto: ApproveReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.approveProgrammeDraft(req.user, programmeId, draftId, dto, idempotencyKey);
  }

  @Post("programmes/:programmeId/drafts/:draftId/return")
  @Roles("SUPER_ADMIN")
  returnProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
    @Body() dto: ReturnReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.returnProgrammeDraft(req.user, programmeId, draftId, dto, idempotencyKey);
  }

  @Post("programmes/:programmeId/drafts/:draftId/discard")
  @Roles("SUPER_ADMIN")
  discardProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
    @Body() dto: DiscardReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.discardProgrammeDraft(req.user, programmeId, draftId, dto, idempotencyKey);
  }

  @Post("programmes/:programmeId/drafts/:draftId/publish")
  @Roles("SUPER_ADMIN")
  publishProgrammeDraft(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("draftId") draftId: string,
    @Body() dto: PublishReferralProgrammeDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.publishProgrammeDraft(req.user, programmeId, draftId, dto, idempotencyKey);
  }

  @Get("programmes/:programmeId/versions")
  @Roles(...PLATFORM_READ_ROLES)
  listProgrammeVersions(@Param("programmeId") programmeId: string) {
    return this.referrals.listProgrammeVersions(programmeId);
  }

  @Post("programmes/:programmeId/versions/:versionId/withdraw")
  @Roles("SUPER_ADMIN")
  withdrawProgrammeVersion(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Param("versionId") versionId: string,
    @Body() dto: ReferralProgrammeVersionLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.withdrawProgrammeVersion(req.user, programmeId, versionId, dto, idempotencyKey);
  }

  @Post("programmes/:programmeId/archive")
  @Roles("SUPER_ADMIN")
  archiveProgramme(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Body() dto: ReferralProgrammeLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.archiveProgramme(req.user, programmeId, dto, idempotencyKey);
  }

  @Post("programmes/:programmeId/restore")
  @Roles("SUPER_ADMIN")
  restoreProgramme(
    @Req() req: PlatformAuthRequest,
    @Param("programmeId") programmeId: string,
    @Body() dto: ReferralProgrammeLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.restoreProgramme(req.user, programmeId, dto, idempotencyKey);
  }

  @Get("programmes/:programmeId/activity")
  @Roles(...PLATFORM_READ_ROLES)
  listProgrammeActivity(
    @Param("programmeId") programmeId: string,
    @Query() query: ReferralActivityQueryDto,
  ) {
    return this.referrals.listActivity(query, { programmeId });
  }

  @Get("referrers")
  @Roles(...PLATFORM_READ_ROLES)
  listReferrers(@Query() query: ReferrerQueryDto) {
    return this.referrals.listReferrers(query);
  }

  @Post("referrers")
  @Roles(...PLATFORM_OPERATOR_ROLES)
  createReferrer(
    @Req() req: PlatformAuthRequest,
    @Body() dto: CreateCustomerReferrerDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.createReferrer(req.user, dto, idempotencyKey);
  }

  @Patch("referrers/:referrerId")
  @Roles(...PLATFORM_OPERATOR_ROLES)
  updateReferrer(
    @Req() req: PlatformAuthRequest,
    @Param("referrerId") referrerId: string,
    @Body() dto: UpdateCustomerReferrerDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.updateReferrer(req.user, referrerId, dto, idempotencyKey);
  }

  @Post("referrers/:referrerId/suspend")
  @Roles("SUPER_ADMIN")
  suspendReferrer(
    @Req() req: PlatformAuthRequest,
    @Param("referrerId") referrerId: string,
    @Body() dto: ReferrerLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.transitionReferrer(req.user, referrerId, "SUSPEND", dto, idempotencyKey);
  }

  @Post("referrers/:referrerId/restore")
  @Roles("SUPER_ADMIN")
  restoreReferrer(
    @Req() req: PlatformAuthRequest,
    @Param("referrerId") referrerId: string,
    @Body() dto: ReferrerLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.transitionReferrer(req.user, referrerId, "RESTORE", dto, idempotencyKey);
  }

  @Post("referrers/:referrerId/archive")
  @Roles("SUPER_ADMIN")
  archiveReferrer(
    @Req() req: PlatformAuthRequest,
    @Param("referrerId") referrerId: string,
    @Body() dto: ReferrerLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.transitionReferrer(req.user, referrerId, "ARCHIVE", dto, idempotencyKey);
  }

  @Get("referrers/:referrerId/codes")
  @Roles(...PLATFORM_READ_ROLES)
  listReferralCodes(
    @Param("referrerId") referrerId: string,
    @Query() query: ReferralCodeQueryDto,
  ) {
    return this.referrals.listReferralCodes(referrerId, query);
  }

  @Post("referrers/:referrerId/codes")
  @Roles(...PLATFORM_OPERATOR_ROLES)
  createReferralCode(
    @Req() req: PlatformAuthRequest,
    @Param("referrerId") referrerId: string,
    @Body() dto: CreateReferralCodeDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.createReferralCode(req.user, referrerId, dto, idempotencyKey);
  }

  @Post("codes/:codeId/suspend")
  @Roles("SUPER_ADMIN")
  suspendReferralCode(
    @Req() req: PlatformAuthRequest,
    @Param("codeId") codeId: string,
    @Body() dto: ReferralCodeLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.transitionReferralCode(req.user, codeId, "SUSPEND", dto, idempotencyKey);
  }

  @Post("codes/:codeId/restore")
  @Roles("SUPER_ADMIN")
  restoreReferralCode(
    @Req() req: PlatformAuthRequest,
    @Param("codeId") codeId: string,
    @Body() dto: ReferralCodeLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.transitionReferralCode(req.user, codeId, "RESTORE", dto, idempotencyKey);
  }

  @Post("codes/:codeId/archive")
  @Roles("SUPER_ADMIN")
  archiveReferralCode(
    @Req() req: PlatformAuthRequest,
    @Param("codeId") codeId: string,
    @Body() dto: ReferralCodeLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.referrals.transitionReferralCode(req.user, codeId, "ARCHIVE", dto, idempotencyKey);
  }

  @Get("records")
  @Roles(...PLATFORM_READ_ROLES)
  listReferralRecords(@Query() query: ReferralRecordQueryDto) {
    return this.referrals.listReferralRecords(query);
  }

  @Get("activity")
  @Roles(...PLATFORM_READ_ROLES)
  listActivity(@Query() query: ReferralActivityQueryDto) {
    return this.referrals.listActivity(query);
  }

  @Get("activity/export/:format")
  @Roles(...PLATFORM_READ_ROLES)
  exportActivity(
    @Req() req: PlatformAuthRequest,
    @Param("format") format: string,
    @Query() query: ReferralActivityQueryDto,
  ) {
    return this.referrals.exportActivity(req.user, query, format);
  }
}

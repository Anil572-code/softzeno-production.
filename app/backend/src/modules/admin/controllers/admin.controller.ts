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
import { ActivateClientOnboardingDto } from "../dto/activate-client-onboarding.dto";
import { AdminClientsQueryDto } from "../dto/admin-clients-query.dto";
import { AdminOnboardingQueryDto } from "../dto/admin-onboarding-query.dto";
import { AdminSubscriptionsQueryDto } from "../dto/admin-subscriptions-query.dto";
import {
  ClientWorkspaceAuditQueryDto,
  ClientWorkspaceOutletsQueryDto,
  ClientWorkspaceTerminalsQueryDto,
  ClientWorkspaceUsersQueryDto,
} from "../dto/client-workspace-resource-query.dto";
import { CreateClientOutletDto } from "../dto/create-client-outlet.dto";
import { UpdateClientOutletDto } from "../dto/update-client-outlet.dto";
import {
  ProvisionClientOperationalStationDto,
  TransitionClientOperationalStationDto,
  UpdateClientOperationalStationDto,
} from "../dto/admin-operational-station.dto";
import { TransitionClientOutletDto } from "../dto/transition-client-outlet.dto";
import { InitiateClientOwnerRecoveryDto } from "../dto/initiate-client-owner-recovery.dto";
import { UpdateClientIdentityDto } from "../dto/update-client-identity.dto";
import { CreateSubscriptionOverrideDto, RevokeSubscriptionOverrideDto } from "../dto/create-subscription-override.dto";
import { CreateSubscriptionPlanDto } from "../dto/create-subscription-plan.dto";
import { CreateSubscriptionPlanVersionDto } from "../dto/create-subscription-plan-version.dto";
import { UpdateSubscriptionPlanIdentityDto } from "../dto/update-subscription-plan-identity.dto";
import {
  ApproveSubscriptionPlanDraftDto,
  CreateSubscriptionPlanDraftDto,
  DiscardSubscriptionPlanDraftDto,
  PublishSubscriptionPlanDraftDto,
  ReturnSubscriptionPlanDraftDto,
  SaveSubscriptionPlanDraftDto,
  SubmitSubscriptionPlanDraftDto,
} from "../dto/subscription-plan-draft.dto";
import {
  RetireSubscriptionPlanVersionDto,
  TransitionSubscriptionPlanDto,
} from "../dto/transition-subscription-plan.dto";
import { TransitionSubscriptionDto } from "../dto/transition-subscription.dto";
import { SubscriptionManagementService } from "../services/subscription-management.service";
import { CancelClientOnboardingDto } from "../dto/cancel-client-onboarding.dto";
import { CreateClientOnboardingDraftDto } from "../dto/create-client-onboarding-draft.dto";
import { UpdateClientOnboardingDraftDto } from "../dto/update-client-onboarding-draft.dto";
import { ValidateClientOnboardingDto } from "../dto/validate-client-onboarding.dto";
import { TransitionClientLifecycleDto } from "../dto/transition-client-lifecycle.dto";
import { AdminService } from "../services/admin.service";
import { AdminStationGovernanceService } from "../services/admin-station-governance.service";
import { ClientLifecycleService } from "../services/client-lifecycle.service";
import { ClientOwnerEmailChangeService } from "../services/client-owner-email-change.service";
import { RequestClientOwnerEmailChangeDto, CompleteClientOwnerEmailChangeDto } from "../dto/client-owner-email-change.dto";
import { ClientOnboardingService } from "../services/client-onboarding.service";

const PLATFORM_READ_ROLES = [
  "SUPER_ADMIN",
  "SUPPORT_ADMIN",
  "SALES_ADMIN",
] as const;

const PLATFORM_DRAFT_ROLES = ["SUPER_ADMIN", "SALES_ADMIN"] as const;

type PlatformAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string | null;
    platformRole?: string | null;
    sessionId?: string | null;
    platformMfaVerified?: boolean;
    platformMembership?: {
      id: string;
      role: string;
      status: string;
    } | null;
  };
};

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly clientOnboardingService: ClientOnboardingService,
    private readonly clientLifecycleService: ClientLifecycleService,
    private readonly subscriptionManagementService: SubscriptionManagementService,
    private readonly adminStationGovernanceService: AdminStationGovernanceService,
    private readonly ownerEmailChanges: ClientOwnerEmailChangeService,
  ) {}

  @Get("overview")
  @Roles(...PLATFORM_READ_ROLES)
  getOverview() {
    return this.adminService.getOverview();
  }

  @Get("clients")
  @Roles(...PLATFORM_READ_ROLES)
  getClients(@Query() query: AdminClientsQueryDto) {
    return this.adminService.getClients(query);
  }

  @Get("clients/:businessId")
  @Roles(...PLATFORM_READ_ROLES)
  getClientDetail(@Param("businessId") businessId: string) {
    return this.adminService.getClientDetail(businessId);
  }

  @Get("clients/:businessId/outlets")
  @Roles(...PLATFORM_READ_ROLES)
  getClientOutlets(
    @Param("businessId") businessId: string,
    @Query() query: ClientWorkspaceOutletsQueryDto,
  ) {
    return this.adminService.getClientOutlets(businessId, query);
  }

  @Get("clients/:businessId/outlets/:outletId/governance")
  @Roles(...PLATFORM_READ_ROLES)
  getClientOutletGovernance(
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
  ) {
    return this.adminService.getClientOutletGovernance(
      businessId,
      outletId,
    );
  }

  @Post("clients/:businessId/outlets")
  @Roles("SUPER_ADMIN")
  createClientOutlet(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Body() dto: CreateClientOutletDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.adminService.createClientOutlet(
      req.user,
      businessId,
      dto,
      idempotencyKey,
    );
  }

  @Patch("clients/:businessId/outlets/:outletId")
  @Roles("SUPER_ADMIN")
  updateClientOutlet(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
    @Body() dto: UpdateClientOutletDto,
  ) {
    return this.adminService.updateClientOutlet(
      req.user,
      businessId,
      outletId,
      dto,
    );
  }

  @Post("clients/:businessId/outlets/:outletId/transition")
  @Roles("SUPER_ADMIN")
  transitionClientOutlet(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
    @Body() dto: TransitionClientOutletDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.adminService.transitionClientOutlet(
      req.user,
      businessId,
      outletId,
      dto,
      idempotencyKey,
    );
  }

  @Get("clients/:businessId/terminals")
  @Roles(...PLATFORM_READ_ROLES)
  getClientTerminals(
    @Param("businessId") businessId: string,
    @Query() query: ClientWorkspaceTerminalsQueryDto,
  ) {
    return this.adminService.getClientTerminals(businessId, query);
  }

  @Get("clients/:businessId/outlets/:outletId/operational-stations/governance")
  @Roles(...PLATFORM_READ_ROLES)
  getClientOperationalStationGovernance(
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
  ) {
    return this.adminStationGovernanceService.getGovernance(
      businessId,
      outletId,
    );
  }

  @Post("clients/:businessId/outlets/:outletId/operational-stations")
  @Roles("SUPER_ADMIN")
  provisionClientOperationalStation(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
    @Body() dto: ProvisionClientOperationalStationDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.adminStationGovernanceService.provision(
      req.user,
      businessId,
      outletId,
      dto,
      idempotencyKey,
    );
  }

  @Patch("clients/:businessId/outlets/:outletId/operational-stations/:terminalId")
  @Roles("SUPER_ADMIN")
  updateClientOperationalStation(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
    @Param("terminalId") terminalId: string,
    @Body() dto: UpdateClientOperationalStationDto,
  ) {
    return this.adminStationGovernanceService.update(
      req.user,
      businessId,
      outletId,
      terminalId,
      dto,
    );
  }

  @Get("clients/:businessId/outlets/:outletId/operational-stations/:terminalId/impact")
  @Roles(...PLATFORM_READ_ROLES)
  getClientOperationalStationImpact(
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
    @Param("terminalId") terminalId: string,
    @Query("action") action?: string,
  ) {
    return this.adminStationGovernanceService.getImpact(
      businessId,
      outletId,
      terminalId,
      action,
    );
  }

  @Post("clients/:businessId/outlets/:outletId/operational-stations/:terminalId/transition")
  @Roles("SUPER_ADMIN")
  transitionClientOperationalStation(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Param("outletId") outletId: string,
    @Param("terminalId") terminalId: string,
    @Body() dto: TransitionClientOperationalStationDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.adminStationGovernanceService.transition(
      req.user,
      businessId,
      outletId,
      terminalId,
      dto,
      idempotencyKey,
    );
  }

  @Get("clients/:businessId/users")
  @Roles(...PLATFORM_READ_ROLES)
  getClientUsers(
    @Param("businessId") businessId: string,
    @Query() query: ClientWorkspaceUsersQueryDto,
  ) {
    return this.adminService.getClientUsers(businessId, query);
  }

  @Get("clients/:businessId/audit")
  @Roles(...PLATFORM_READ_ROLES)
  getClientAudit(
    @Param("businessId") businessId: string,
    @Query() query: ClientWorkspaceAuditQueryDto,
  ) {
    return this.adminService.getClientAudit(businessId, query);
  }

  @Patch("clients/:businessId/identity")
  @Roles("SUPER_ADMIN")
  updateClientIdentity(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Body() dto: UpdateClientIdentityDto,
  ) {
    return this.adminService.updateClientIdentity(
      req.user,
      businessId,
      dto,
    );
  }

  @Post("clients/:businessId/owner-recovery")
  @Roles("SUPER_ADMIN")
  initiateClientOwnerRecovery(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Body() dto: InitiateClientOwnerRecoveryDto,
  ) {
    return this.adminService.initiateClientOwnerRecovery(
      req.user,
      businessId,
      dto,
    );
  }

  @Get("clients/:businessId/owner-email-change/readiness")
  @Roles("SUPER_ADMIN")
  ownerEmailChangeReadiness(@Req() req: PlatformAuthRequest, @Param("businessId") businessId: string) {
    return this.ownerEmailChanges.readiness(req.user, businessId);
  }

  @Post("clients/:businessId/owner-email-change")
  @Roles("SUPER_ADMIN")
  requestOwnerEmailChange(@Req() req: PlatformAuthRequest, @Param("businessId") businessId: string,
    @Body() dto: RequestClientOwnerEmailChangeDto) {
    return this.ownerEmailChanges.initiate(req.user, businessId, dto);
  }

  @Get("clients/:businessId/owner-email-change/:reference")
  @Roles("SUPER_ADMIN")
  ownerEmailChangeStatus(@Req() req: PlatformAuthRequest, @Param("businessId") businessId: string,
    @Param("reference") reference: string) {
    return this.ownerEmailChanges.status(req.user, businessId, reference);
  }

  @Post("clients/:businessId/owner-email-change/:reference/complete")
  @Roles("SUPER_ADMIN")
  completeOwnerEmailChange(@Req() req: PlatformAuthRequest, @Param("businessId") businessId: string,
    @Param("reference") reference: string, @Body() dto: CompleteClientOwnerEmailChangeDto) {
    return this.ownerEmailChanges.complete(req.user, businessId, reference, dto);
  }

  @Get("clients/:businessId/lifecycle")
  @Roles(...PLATFORM_READ_ROLES)
  getClientLifecycle(@Param("businessId") businessId: string) {
    return this.clientLifecycleService.getLifecycle(businessId);
  }

  @Post("clients/:businessId/lifecycle/transition")
  @Roles("SUPER_ADMIN")
  transitionClientLifecycle(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Body() dto: TransitionClientLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.clientLifecycleService.transition(
      req.user,
      businessId,
      dto,
      idempotencyKey,
    );
  }


  @Get("plans")
  @Roles(...PLATFORM_READ_ROLES)
  listSubscriptionPlans() {
    return this.subscriptionManagementService.listPlans();
  }

  @Post("plans")
  @Roles("SUPER_ADMIN")
  createSubscriptionPlan(
    @Req() req: PlatformAuthRequest,
    @Body() dto: CreateSubscriptionPlanDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.createPlan(
      req.user,
      dto,
      idempotencyKey,
    );
  }

  @Patch("plans/:planId/identity")
  @Roles("SUPER_ADMIN")
  updateSubscriptionPlanIdentity(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Body() dto: UpdateSubscriptionPlanIdentityDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.updatePlanIdentity(
      req.user,
      planId,
      dto,
      idempotencyKey,
    );
  }

  @Get("plans/:planId/audit")
  @Roles(...PLATFORM_READ_ROLES)
  listSubscriptionPlanAudit(@Param("planId") planId: string) {
    return this.subscriptionManagementService.listPlanAudit(planId);
  }

  @Get("plans/:planId/drafts")
  @Roles(...PLATFORM_READ_ROLES)
  listSubscriptionPlanDrafts(@Param("planId") planId: string) {
    return this.subscriptionManagementService.listPlanDrafts(planId);
  }

  @Post("plans/:planId/drafts")
  @Roles("SUPER_ADMIN")
  createSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Body() dto: CreateSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.createPlanDraft(
      req.user,
      planId,
      dto,
      idempotencyKey,
    );
  }

  @Get("plans/:planId/drafts/:draftId")
  @Roles(...PLATFORM_READ_ROLES)
  getSubscriptionPlanDraft(
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
  ) {
    return this.subscriptionManagementService.getPlanDraft(planId, draftId);
  }

  @Patch("plans/:planId/drafts/:draftId")
  @Roles("SUPER_ADMIN")
  saveSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
    @Body() dto: SaveSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.savePlanDraft(
      req.user,
      planId,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Get("plans/:planId/drafts/:draftId/preview")
  @Roles(...PLATFORM_READ_ROLES)
  previewSubscriptionPlanDraft(
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
  ) {
    return this.subscriptionManagementService.previewPlanDraft(planId, draftId);
  }

  @Post("plans/:planId/drafts/:draftId/submit")
  @Roles("SUPER_ADMIN")
  submitSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
    @Body() dto: SubmitSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.submitPlanDraft(
      req.user,
      planId,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Post("plans/:planId/drafts/:draftId/approve")
  @Roles("SUPER_ADMIN")
  approveSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
    @Body() dto: ApproveSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.approvePlanDraft(
      req.user,
      planId,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Post("plans/:planId/drafts/:draftId/return")
  @Roles("SUPER_ADMIN")
  returnSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
    @Body() dto: ReturnSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.returnPlanDraft(
      req.user,
      planId,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Post("plans/:planId/drafts/:draftId/discard")
  @Roles("SUPER_ADMIN")
  discardSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
    @Body() dto: DiscardSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.discardPlanDraft(
      req.user,
      planId,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Post("plans/:planId/drafts/:draftId/publish")
  @Roles("SUPER_ADMIN")
  publishSubscriptionPlanDraft(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("draftId") draftId: string,
    @Body() dto: PublishSubscriptionPlanDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.publishPlanDraft(
      req.user,
      planId,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Post("plans/:planId/versions")
  @Roles("SUPER_ADMIN")
  createSubscriptionPlanVersion(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Body() dto: CreateSubscriptionPlanVersionDto,
  ) {
    return this.subscriptionManagementService.createPlanVersion(
      req.user,
      planId,
      dto,
    );
  }

  @Post("plans/:planId/transition")
  @Roles("SUPER_ADMIN")
  transitionSubscriptionPlan(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Body() dto: TransitionSubscriptionPlanDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.transitionPlan(
      req.user,
      planId,
      dto,
      idempotencyKey,
    );
  }

  @Post("plans/:planId/versions/:versionId/retire")
  @Roles("SUPER_ADMIN")
  retireSubscriptionPlanVersion(
    @Req() req: PlatformAuthRequest,
    @Param("planId") planId: string,
    @Param("versionId") versionId: string,
    @Body() dto: RetireSubscriptionPlanVersionDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.retirePlanVersion(
      req.user,
      planId,
      versionId,
      dto,
      idempotencyKey,
    );
  }

  @Get("subscriptions")
  @Roles(...PLATFORM_READ_ROLES)
  listSubscriptions(@Query() query: AdminSubscriptionsQueryDto) {
    return this.subscriptionManagementService.listSubscriptions(query);
  }

  @Get("clients/:businessId/subscription-management")
  @Roles(...PLATFORM_READ_ROLES)
  getClientSubscriptionManagement(
    @Param("businessId") businessId: string,
  ) {
    return this.subscriptionManagementService.getBusinessSubscription(
      businessId,
    );
  }

  @Post("clients/:businessId/subscription/transition")
  @Roles("SUPER_ADMIN")
  transitionSubscription(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Body() dto: TransitionSubscriptionDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.transition(
      req.user,
      businessId,
      dto,
      idempotencyKey,
    );
  }

  @Post("clients/:businessId/subscription/overrides")
  @Roles("SUPER_ADMIN")
  createSubscriptionOverride(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Body() dto: CreateSubscriptionOverrideDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.createOverride(
      req.user,
      businessId,
      dto,
      idempotencyKey,
    );
  }

  @Post("clients/:businessId/subscription/overrides/:overrideId/revoke")
  @Roles("SUPER_ADMIN")
  revokeSubscriptionOverride(
    @Req() req: PlatformAuthRequest,
    @Param("businessId") businessId: string,
    @Param("overrideId") overrideId: string,
    @Body() dto: RevokeSubscriptionOverrideDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.subscriptionManagementService.revokeOverride(
      req.user,
      businessId,
      overrideId,
      dto,
      idempotencyKey,
    );
  }

  @Get("onboarding")
  @Roles(...PLATFORM_READ_ROLES)
  listOnboardingDrafts(@Query() query: AdminOnboardingQueryDto) {
    return this.clientOnboardingService.listDrafts(query);
  }

  @Post("onboarding")
  @Roles(...PLATFORM_DRAFT_ROLES)
  createOnboardingDraft(
    @Req() req: PlatformAuthRequest,
    @Body() dto: CreateClientOnboardingDraftDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.clientOnboardingService.createDraft(
      req.user,
      dto,
      idempotencyKey,
    );
  }

  @Get("onboarding/:draftId")
  @Roles(...PLATFORM_READ_ROLES)
  getOnboardingDraft(@Param("draftId") draftId: string) {
    return this.clientOnboardingService.getDraft(draftId);
  }

  @Patch("onboarding/:draftId")
  @Roles(...PLATFORM_DRAFT_ROLES)
  updateOnboardingDraft(
    @Req() req: PlatformAuthRequest,
    @Param("draftId") draftId: string,
    @Body() dto: UpdateClientOnboardingDraftDto,
  ) {
    return this.clientOnboardingService.updateDraft(req.user, draftId, dto);
  }

  @Post("onboarding/:draftId/validate")
  @Roles(...PLATFORM_DRAFT_ROLES)
  validateOnboardingDraft(
    @Req() req: PlatformAuthRequest,
    @Param("draftId") draftId: string,
    @Body() dto: ValidateClientOnboardingDto,
  ) {
    return this.clientOnboardingService.validateDraft(
      req.user,
      draftId,
      dto.version,
    );
  }

  @Post("onboarding/:draftId/activate")
  @Roles("SUPER_ADMIN")
  activateOnboardingDraft(
    @Req() req: PlatformAuthRequest,
    @Param("draftId") draftId: string,
    @Body() dto: ActivateClientOnboardingDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.clientOnboardingService.activateDraft(
      req.user,
      draftId,
      dto,
      idempotencyKey,
    );
  }

  @Post("onboarding/:draftId/reissue-owner-invitation")
  @Roles("SUPER_ADMIN")
  reissueOwnerInvitation(
    @Req() req: PlatformAuthRequest,
    @Param("draftId") draftId: string,
  ) {
    return this.clientOnboardingService.reissueOwnerInvitation(
      req.user,
      draftId,
    );
  }

  @Post("onboarding/:draftId/cancel")
  @Roles(...PLATFORM_DRAFT_ROLES)
  cancelOnboardingDraft(
    @Req() req: PlatformAuthRequest,
    @Param("draftId") draftId: string,
    @Body() dto: CancelClientOnboardingDto,
  ) {
    return this.clientOnboardingService.cancelDraft(req.user, draftId, dto);
  }
}

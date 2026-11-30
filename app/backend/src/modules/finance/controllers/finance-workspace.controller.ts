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
import {
  AccountingEventStatus,
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceAccountingPeriodStatus,
  FinanceDimensionStatus,
  FinanceDimensionType,
  FinanceJournalStatus,
  FinanceJournalType,
  FinanceMigrationStatus,
  FinanceOpeningBalanceStatus,
  PlatformModuleKey,
} from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceAccountAuthorityService } from "../services/finance-account-authority.service";
import { FinanceAccountingPeriodAuthorityService } from "../services/finance-accounting-period-authority.service";
import { FinanceAccountRoleMapService } from "../services/finance-account-role-map.service";
import { FinanceDimensionAuthorityService } from "../services/finance-dimension-authority.service";
import { FinanceFinancialReportingService } from "../services/finance-financial-reporting.service";
import { FinanceJournalAuthorityService } from "../services/finance-journal-authority.service";
import { FinanceLegacyMigrationAuthorityService } from "../services/finance-legacy-migration-authority.service";
import { FinanceOpeningBalanceAuthorityService } from "../services/finance-opening-balance-authority.service";
import { FinanceWorkspaceReadService } from "../services/finance-workspace-read.service";
import { FinanceOperationalBridgeService } from "../services/finance-operational-bridge.service";
import { FinanceProductionSetupService } from "../services/finance-production-setup.service";
import { FinancePaymentSettlementFoundationService } from "../services/finance-payment-settlement-foundation.service";

type FinanceAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

const FINANCE_TENANT_ROLES = ["OWNER", "MANAGER", "ACCOUNTANT"] as const;

@Controller("finance")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceWorkspaceController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly workspace: FinanceWorkspaceReadService,
    private readonly accounts: FinanceAccountAuthorityService,
    private readonly roleMappings: FinanceAccountRoleMapService,
    private readonly dimensions: FinanceDimensionAuthorityService,
    private readonly periods: FinanceAccountingPeriodAuthorityService,
    private readonly journals: FinanceJournalAuthorityService,
    private readonly openings: FinanceOpeningBalanceAuthorityService,
    private readonly migrations: FinanceLegacyMigrationAuthorityService,
    private readonly reporting: FinanceFinancialReportingService,
    private readonly operationalBridge: FinanceOperationalBridgeService,
    private readonly productionSetup: FinanceProductionSetupService,
    private readonly paymentSettlementFoundation: FinancePaymentSettlementFoundationService,
  ) {}

  private async assertFinanceEntitled(businessId: string) {
    await this.subscriptions.assertModuleEntitled(
      businessId,
      PlatformModuleKey.FINANCE_CORE,
    );
  }

  private cleanText(value: unknown, maxLength = 160) {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, maxLength) : undefined;
  }

  private positiveInt(value: unknown, fallback: number, max: number) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return Math.min(Math.floor(parsed), max);
  }

  private bool(value: unknown, fallback = false) {
    const text = String(value ?? "").trim().toLowerCase();
    if (!text) return fallback;
    return ["1", "true", "yes", "on"].includes(text);
  }

  private enumValue<T extends string>(
    value: unknown,
    allowed: readonly T[],
  ): T | undefined {
    const text = this.cleanText(value, 80);
    if (!text) return undefined;
    return allowed.includes(text as T) ? (text as T) : undefined;
  }

  private actor(req: FinanceAuthRequest, reason?: unknown) {
    return {
      actorUserId: req.user.userId,
      actorName: req.user.email,
      reason: this.cleanText(reason, 1000),
    };
  }

  @Get("workspace")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.view")
  async getWorkspace(@Req() req: FinanceAuthRequest) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.workspace.getWorkspace(req.user.businessId);
  }

  @Get("accounts")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.coa.view")
  async getAccounts(
    @Req() req: FinanceAuthRequest,
    @Query("accountClass") accountClass?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.accounts.list(req.user.businessId, {
      accountClass: this.enumValue(
        accountClass,
        Object.values(FinanceAccountClass),
      ),
      status: this.enumValue(status, Object.values(FinanceAccountStatus)),
      search: this.cleanText(search, 120),
    });
  }

  @Get("account-role-mappings")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.coa.view")
  async getAccountRoleMappings(@Req() req: FinanceAuthRequest) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.roleMappings.list(req.user.businessId);
  }

  @Get("dimensions")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.coa.view")
  async getDimensions(
    @Req() req: FinanceAuthRequest,
    @Query("type") type?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.dimensions.list(req.user.businessId, {
      type: this.enumValue(type, Object.values(FinanceDimensionType)),
      status: this.enumValue(status, Object.values(FinanceDimensionStatus)),
      search: this.cleanText(search, 120),
    });
  }

  @Get("periods")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.period.view")
  async getPeriods(
    @Req() req: FinanceAuthRequest,
    @Query("fiscalYearId") fiscalYearId?: string,
    @Query("status") status?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.periods.list(req.user.businessId, {
      fiscalYearId: this.cleanText(fiscalYearId, 80),
      status: this.enumValue(
        status,
        Object.values(FinanceAccountingPeriodStatus),
      ),
    });
  }

  @Get("journals")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getJournals(
    @Req() req: FinanceAuthRequest,
    @Query("status") status?: string,
    @Query("type") type?: string,
    @Query("accountingPeriodId") accountingPeriodId?: string,
    @Query("fromPostingDate") fromPostingDate?: string,
    @Query("toPostingDate") toPostingDate?: string,
    @Query("sourceModule") sourceModule?: string,
    @Query("sourceDocumentId") sourceDocumentId?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.journals.list(req.user.businessId, {
      status: this.enumValue(status, Object.values(FinanceJournalStatus)),
      type: this.enumValue(type, Object.values(FinanceJournalType)),
      accountingPeriodId: this.cleanText(accountingPeriodId, 80),
      fromPostingDate: this.cleanText(fromPostingDate, 40),
      toPostingDate: this.cleanText(toPostingDate, 40),
      sourceModule: this.cleanText(sourceModule, 80),
      sourceDocumentId: this.cleanText(sourceDocumentId, 120),
    });
  }

  @Get("journals/:journalId")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getJournal(
    @Req() req: FinanceAuthRequest,
    @Param("journalId") journalId: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.journals.getRequired(
      req.user.businessId,
      this.cleanText(journalId, 80) ?? "",
    );
  }

  @Get("opening-balances")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.openingBalance.view")
  async getOpeningBalances(
    @Req() req: FinanceAuthRequest,
    @Query("status") status?: string,
    @Query("fiscalYearId") fiscalYearId?: string,
    @Query("accountingPeriodId") accountingPeriodId?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.list(req.user.businessId, {
      status: this.enumValue(
        status,
        Object.values(FinanceOpeningBalanceStatus),
      ),
      fiscalYearId: this.cleanText(fiscalYearId, 80),
      accountingPeriodId: this.cleanText(accountingPeriodId, 80),
    });
  }

  @Get("migrations")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.migration.manage")
  async getMigrations(
    @Req() req: FinanceAuthRequest,
    @Query("status") status?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.list(req.user.businessId, {
      status: this.enumValue(status, Object.values(FinanceMigrationStatus)),
    });
  }

  @Get("accounting-events")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.audit.view")
  async getAccountingEvents(
    @Req() req: FinanceAuthRequest,
    @Query("status") status?: string,
    @Query("sourceModule") sourceModule?: string,
    @Query("search") search?: string,
    @Query("limit") limit?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.workspace.getAccountingEvents(req.user.businessId, {
      status: this.enumValue(status, Object.values(AccountingEventStatus)),
      sourceModule: this.cleanText(sourceModule, 80),
      search: this.cleanText(search, 160),
      limit: this.positiveInt(limit, 100, 250),
    });
  }

  @Get("audit")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.audit.view")
  async getAudit(
    @Req() req: FinanceAuthRequest,
    @Query("entityType") entityType?: string,
    @Query("action") action?: string,
    @Query("limit") limit?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.workspace.getAuditEvents(req.user.businessId, {
      entityType: this.cleanText(entityType, 80),
      action: this.cleanText(action, 120),
      limit: this.positiveInt(limit, 100, 250),
    });
  }

  @Get("trial-balance")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getTrialBalance(
    @Req() req: FinanceAuthRequest,
    @Query("fromPostingDate") fromPostingDate?: string,
    @Query("toPostingDate") toPostingDate?: string,
    @Query("includeZeroAccounts") includeZeroAccounts?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.reporting.trialBalance(req.user.businessId, {
      fromPostingDate: this.cleanText(fromPostingDate, 40),
      toPostingDate: this.requiredDateText(toPostingDate),
      includeZeroAccounts: this.bool(includeZeroAccounts),
    });
  }

  @Get("general-ledger")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getGeneralLedger(
    @Req() req: FinanceAuthRequest,
    @Query("accountId") accountId?: string,
    @Query("fromPostingDate") fromPostingDate?: string,
    @Query("toPostingDate") toPostingDate?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.reporting.generalLedger(req.user.businessId, {
      accountId: this.cleanText(accountId, 80) ?? "",
      fromPostingDate: this.cleanText(fromPostingDate, 40),
      toPostingDate: this.requiredDateText(toPostingDate),
      page: this.positiveInt(page, 1, 1000000),
      pageSize: this.positiveInt(pageSize, 100, 250),
    });
  }

  @Get("profit-and-loss")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getProfitAndLoss(
    @Req() req: FinanceAuthRequest,
    @Query("fromPostingDate") fromPostingDate?: string,
    @Query("toPostingDate") toPostingDate?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.reporting.profitAndLoss(req.user.businessId, {
      fromPostingDate: this.cleanText(fromPostingDate, 40),
      toPostingDate: this.requiredDateText(toPostingDate),
    });
  }

  @Get("balance-sheet")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getBalanceSheet(
    @Req() req: FinanceAuthRequest,
    @Query("asOfPostingDate") asOfPostingDate?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.reporting.balanceSheet(req.user.businessId, {
      asOfPostingDate: this.requiredDateText(asOfPostingDate),
    });
  }

  @Get("cash-flow")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getCashFlow(
    @Req() req: FinanceAuthRequest,
    @Query("fromPostingDate") fromPostingDate?: string,
    @Query("toPostingDate") toPostingDate?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.reporting.cashFlow(req.user.businessId, {
      fromPostingDate: this.cleanText(fromPostingDate, 40),
      toPostingDate: this.requiredDateText(toPostingDate),
    });
  }

  @Get("journal-register")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async getJournalRegister(
    @Req() req: FinanceAuthRequest,
    @Query("fromPostingDate") fromPostingDate?: string,
    @Query("toPostingDate") toPostingDate?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("type") type?: string,
    @Query("status") status?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.reporting.journalRegister(req.user.businessId, {
      fromPostingDate: this.cleanText(fromPostingDate, 40),
      toPostingDate: this.requiredDateText(toPostingDate),
      page: this.positiveInt(page, 1, 1000000),
      pageSize: this.positiveInt(pageSize, 50, 250),
      type: this.enumValue(type, Object.values(FinanceJournalType)),
      status: this.enumValue(status, Object.values(FinanceJournalStatus)),
    });
  }


  @Get("production-status")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.view")
  async getProductionStatus(@Req() req: FinanceAuthRequest) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.productionSetup.status(req.user.businessId);
  }

  @Post("setup/prepare")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async prepareFinance(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.productionSetup.prepare(
      req.user.businessId,
      this.actor(req, body?.reason),
    );
  }

  @Get("setup/payment-settlement-foundation")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.coa.view")
  async getPaymentSettlementFoundation(@Req() req: FinanceAuthRequest) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.paymentSettlementFoundation.preview(req.user.businessId);
  }

  @Post("setup/payment-settlement-foundation/upgrade")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async upgradePaymentSettlementFoundation(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.paymentSettlementFoundation.upgrade(
      req.user.businessId,
      this.actor(req, body?.reason),
    );
  }

  @Post("setup/activation-preview")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async previewActivation(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.productionSetup.activationPreview(
      req.user.businessId,
      this.cleanText(body?.cutoverAt, 80),
    );
  }

  @Post("setup/activate")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async activateFinance(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.productionSetup.activate(
      req.user.businessId,
      {
        cutoverAt: this.cleanText(body?.cutoverAt, 80),
        reason: this.cleanText(body?.reason, 1000),
      },
      this.actor(req, body?.reason),
    );
  }

  @Post("operational-sync")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.journal.post")
  async synchronizeOperationalFinance(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.operationalBridge.synchronizeBusiness(
      req.user.businessId,
      this.actor(req, body?.reason ?? "Governed operational Finance synchronization"),
      this.positiveInt(body?.limit, 250, 1000),
    );
  }

  @Post("journals")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.journal.create")
  async createManualJournal(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.journals.createManual(
      req.user.businessId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("journals/:journalId/approve")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.journal.approve")
  async approveManualJournal(
    @Req() req: FinanceAuthRequest,
    @Param("journalId") journalId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.journals.approve(
      req.user.businessId,
      journalId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("journals/:journalId/post")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.journal.post")
  async postManualJournal(
    @Req() req: FinanceAuthRequest,
    @Param("journalId") journalId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.journals.postManual(
      req.user.businessId,
      journalId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("journals/:journalId/reverse")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.journal.reverse")
  async reverseManualJournal(
    @Req() req: FinanceAuthRequest,
    @Param("journalId") journalId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.journals.reversePosted(
      req.user.businessId,
      journalId,
      body,
      this.actor(req, body?.reason),
    );
  }


  @Post("opening-balances")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.openingBalance.manage")
  async createOpeningBalance(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.createDraft(
      req.user.businessId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("opening-balances/:batchId/replace")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.openingBalance.manage")
  async replaceOpeningBalance(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.replaceDraft(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("opening-balances/:batchId/validate")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.openingBalance.manage")
  async validateOpeningBalance(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.validateBatch(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("opening-balances/:batchId/approve")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.openingBalance.manage")
  async approveOpeningBalance(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.approve(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("opening-balances/:batchId/post")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.openingBalance.manage")
  async postOpeningBalance(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.post(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("opening-balances/:batchId/reverse")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.openingBalance.manage")
  async reverseOpeningBalance(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.openings.reverse(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("migrations/legacy-ledger/preview")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async previewLegacyLedger(
    @Req() req: FinanceAuthRequest,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.previewLegacyLedgerSnapshot(req.user.businessId);
  }

  @Get("migrations/legacy-ledger/outstanding-accounts")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async previewLegacyOutstandingAccounts(
    @Req() req: FinanceAuthRequest,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.previewLegacyOutstandingAccounts(req.user.businessId);
  }

  @Post("migrations/:batchId/reconciliation-preview")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async previewLegacyReconciliation(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.previewReconciliation(req.user.businessId, batchId);
  }

  @Post("migrations")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async createLegacyMigration(
    @Req() req: FinanceAuthRequest,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.createDraft(
      req.user.businessId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("migrations/:batchId/validate")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async validateLegacyMigration(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.validateMigration(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("migrations/:batchId/approve")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async approveLegacyMigration(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.approve(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("migrations/:batchId/post")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async postLegacyMigration(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.post(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("migrations/:batchId/reverse")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.migration.manage")
  async reverseLegacyMigration(
    @Req() req: FinanceAuthRequest,
    @Param("batchId") batchId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.migrations.reverse(
      req.user.businessId,
      batchId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("periods/:periodId/close-preview")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.period.view")
  async previewPeriodClose(
    @Req() req: FinanceAuthRequest,
    @Param("periodId") periodId: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.periods.previewCloseImpact(req.user.businessId, periodId);
  }

  @Post("periods/:periodId/close")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.period.close")
  async closePeriod(
    @Req() req: FinanceAuthRequest,
    @Param("periodId") periodId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.periods.close(
      req.user.businessId,
      periodId,
      body,
      this.actor(req, body?.reason),
    );
  }

  @Post("periods/:periodId/reopen")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.period.reopen")
  async reopenPeriod(
    @Req() req: FinanceAuthRequest,
    @Param("periodId") periodId: string,
    @Body() body: any,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.periods.reopen(
      req.user.businessId,
      periodId,
      body,
      this.actor(req, body?.reason),
    );
  }

  private requiredDateText(value: unknown) {
    return this.cleanText(value, 40) ?? new Date().toISOString();
  }
}

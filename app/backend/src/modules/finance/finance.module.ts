import { Module } from "@nestjs/common";
import { PermissionsGuard } from "../../common/guards/permissions.guard";
import { StaffModule } from "../staff/staff.module";
import { FinanceWorkspaceController } from "./controllers/finance-workspace.controller";
import { FinanceBankAccountController } from "./controllers/finance-bank-account.controller";
import { FinanceBankStatementController } from "./controllers/finance-bank-statement.controller";
import { FinanceBankReconciliationController } from "./controllers/finance-bank-reconciliation.controller";
import { FinanceBankMovementController } from "./controllers/finance-bank-movement.controller";
import { FinanceFixedAssetController } from "./controllers/finance-fixed-asset.controller";
import { FinanceAccrualController } from "./controllers/finance-accrual.controller";
import { FinanceWithholdingTaxController } from "./controllers/finance-withholding-tax.controller";
import { AccountingEventGateway } from "./services/accounting-event-gateway.service";
import { AccountingEventIdentityService } from "./services/accounting-event-identity.service";
import { AccountingEventLifecycleService } from "./services/accounting-event-lifecycle.service";
import { AccountingEventRegistryService } from "./services/accounting-event-registry.service";
import { AccountingEventValidationService } from "./services/accounting-event-validation.service";
import { FinanceAccountAuthorityService } from "./services/finance-account-authority.service";
import { FinanceBankAccountAuthorityService } from "./services/finance-bank-account-authority.service";
import { FinanceBankStatementAuthorityService } from "./services/finance-bank-statement-authority.service";
import { FinanceBankReconciliationAuthorityService } from "./services/finance-bank-reconciliation-authority.service";
import { FinanceBankMovementAuthorityService } from "./services/finance-bank-movement-authority.service";
import { FinanceAccountingPeriodAuthorityService } from "./services/finance-accounting-period-authority.service";
import { FinanceAccountRoleMapService } from "./services/finance-account-role-map.service";
import { FinanceDimensionAuthorityService } from "./services/finance-dimension-authority.service";
import { FinanceFoundationService } from "./services/finance-foundation.service";
import { HospitalityCoaTemplateService } from "./services/hospitality-coa-template.service";
import { FinanceJournalAuthorityService } from "./services/finance-journal-authority.service";
import { FinanceJournalSequenceService } from "./services/finance-journal-sequence.service";
import { FinanceJournalValidationService } from "./services/finance-journal-validation.service";
import { FinancePostingRuleRegistryService } from "./services/finance-posting-rule-registry.service";
import { FinancePostingService } from "./services/finance-posting.service";
import { FinanceOpeningBalanceAuthorityService } from "./services/finance-opening-balance-authority.service";
import { FinanceLegacyMigrationAuthorityService } from "./services/finance-legacy-migration-authority.service";
import { FinanceFinancialReportingService } from "./services/finance-financial-reporting.service";
import { FinanceWorkspaceReadService } from "./services/finance-workspace-read.service";
import { FinanceOperationalBridgeService } from "./services/finance-operational-bridge.service";
import { FinanceProductionSetupService } from "./services/finance-production-setup.service";
import { FinancePaymentSettlementFoundationService } from "./services/finance-payment-settlement-foundation.service";
import { FinanceFixedAssetAuthorityService } from "./services/finance-fixed-asset-authority.service";
import { FinanceOpeningFixedAssetAuthorityService } from "./services/finance-opening-fixed-asset-authority.service";
import { FinanceAccrualAuthorityService } from "./services/finance-accrual-authority.service";
import { FinanceWithholdingTaxAuthorityService } from "./services/finance-withholding-tax-authority.service";

/**
 * Canonical Hospitality Finance module.
 *
 * C8 adds a guarded read-only Finance workspace surface while FINANCE_CORE
 * remains inactive. Every HTTP read is JWT/role/permission protected and also
 * fails closed through the canonical subscription entitlement authority.
 */
@Module({
  imports: [StaffModule],
  controllers: [FinanceWorkspaceController, FinanceBankAccountController, FinanceBankStatementController, FinanceBankReconciliationController, FinanceBankMovementController, FinanceFixedAssetController, FinanceAccrualController, FinanceWithholdingTaxController],
  providers: [
    PermissionsGuard,
    FinanceFoundationService,
    AccountingEventIdentityService,
    AccountingEventRegistryService,
    AccountingEventValidationService,
    AccountingEventGateway,
    AccountingEventLifecycleService,
    FinanceAccountAuthorityService,
    FinanceBankAccountAuthorityService,
    FinanceBankStatementAuthorityService,
    FinanceBankReconciliationAuthorityService,
    FinanceBankMovementAuthorityService,
    FinanceAccountingPeriodAuthorityService,
    FinanceAccountRoleMapService,
    FinanceDimensionAuthorityService,
    HospitalityCoaTemplateService,
    FinanceJournalValidationService,
    FinanceJournalSequenceService,
    FinancePostingRuleRegistryService,
    FinanceJournalAuthorityService,
    FinancePostingService,
    FinanceOpeningBalanceAuthorityService,
    FinanceLegacyMigrationAuthorityService,
    FinanceFinancialReportingService,
    FinanceWorkspaceReadService,
    FinanceOperationalBridgeService,
    FinanceProductionSetupService,
    FinancePaymentSettlementFoundationService,
    FinanceFixedAssetAuthorityService,
    FinanceOpeningFixedAssetAuthorityService,
    FinanceAccrualAuthorityService,
    FinanceWithholdingTaxAuthorityService,
  ],
  exports: [
    FinanceFoundationService,
    AccountingEventIdentityService,
    AccountingEventRegistryService,
    AccountingEventGateway,
    AccountingEventLifecycleService,
    FinanceAccountAuthorityService,
    FinanceBankAccountAuthorityService,
    FinanceBankStatementAuthorityService,
    FinanceBankReconciliationAuthorityService,
    FinanceBankMovementAuthorityService,
    FinanceAccountingPeriodAuthorityService,
    FinanceAccountRoleMapService,
    FinanceDimensionAuthorityService,
    HospitalityCoaTemplateService,
    FinanceJournalValidationService,
    FinanceJournalSequenceService,
    FinancePostingRuleRegistryService,
    FinanceJournalAuthorityService,
    FinancePostingService,
    FinanceOpeningBalanceAuthorityService,
    FinanceLegacyMigrationAuthorityService,
    FinanceFinancialReportingService,
    FinanceWorkspaceReadService,
    FinanceOperationalBridgeService,
    FinanceProductionSetupService,
    FinancePaymentSettlementFoundationService,
    FinanceFixedAssetAuthorityService,
    FinanceOpeningFixedAssetAuthorityService,
    FinanceAccrualAuthorityService,
    FinanceWithholdingTaxAuthorityService,
  ],
})
export class FinanceModule {}

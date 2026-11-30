import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceDimensionType,
  FinanceMigrationStatus,
  FinanceOpeningBalanceStatus,
  OutletStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_ACCOUNT_ROLE_SPECIFICATIONS } from "../constants/finance-master-data.constants";
import { FinanceAccountingPeriodAuthorityService } from "./finance-accounting-period-authority.service";
import { FinanceDimensionAuthorityService } from "./finance-dimension-authority.service";
import { FinanceOperationalBridgeService } from "./finance-operational-bridge.service";
import { HospitalityCoaTemplateService } from "./hospitality-coa-template.service";

export type FinanceProductionSetupActor = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

const PRODUCTION_ENTITY = "FINANCE_PRODUCTION";
const PREPARED_ACTION = "FINANCE_PRODUCTION_FOUNDATION_PREPARED";
const ACTIVATED_ACTION = "FINANCE_PRODUCTION_ACTIVATED";
const FINANCE_SETUP_RUNTIME_REVISION = "C9A2-PAY1-C2B1";
const REQUIRED_FINANCE_ROLE_COUNT = Object.keys(
  FINANCE_ACCOUNT_ROLE_SPECIFICATIONS,
).length;

@Injectable()
export class FinanceProductionSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly coa: HospitalityCoaTemplateService,
    private readonly dimensions: FinanceDimensionAuthorityService,
    private readonly periods: FinanceAccountingPeriodAuthorityService,
    private readonly bridge: FinanceOperationalBridgeService,
  ) {}

  async status(businessId: string) {
    const [prepared, activated, historical, postedOpening, postedMigration] =
      await Promise.all([
        this.prisma.financeAuditEvent.findFirst({
          where: { businessId, entityType: PRODUCTION_ENTITY, action: PREPARED_ACTION },
          orderBy: { createdAt: "desc" },
        }),
        this.prisma.financeAuditEvent.findFirst({
          where: { businessId, entityType: PRODUCTION_ENTITY, action: ACTIVATED_ACTION },
          orderBy: { createdAt: "asc" },
        }),
        this.historicalEvidence(businessId, new Date()),
        this.prisma.financeOpeningBalanceBatch.count({
          where: { businessId, status: FinanceOpeningBalanceStatus.POSTED },
        }),
        this.prisma.financeMigrationBatch.count({
          where: { businessId, status: FinanceMigrationStatus.POSTED },
        }),
      ]);

    return {
      runtimeRevision: FINANCE_SETUP_RUNTIME_REVISION,
      prepared: Boolean(prepared),
      preparedAt: prepared?.createdAt ?? null,
      activated: Boolean(activated),
      activatedAt: activated?.createdAt ?? null,
      activationMetadata: activated?.metadata ?? null,
      historicalEvidence: historical,
      postedOpeningBalanceCount: postedOpening,
      postedMigrationCount: postedMigration,
      openingCutoverRequired:
        historical.hasHistoricalOperationalEvidence &&
        postedOpening === 0 &&
        postedMigration === 0,
    };
  }

  async prepare(
    businessId: string,
    actor: FinanceProductionSetupActor = {},
  ) {
    const reason = actor.reason?.trim() || "Prepare canonical Finance production foundation";
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) throw new NotFoundException("Business not found.");

    const accountCount = await this.prisma.financeAccount.count({ where: { businessId } });
    const roleCount = await this.prisma.financeAccountRoleMap.count({ where: { businessId } });
    let coaProvisioned = false;
    const resumedExistingFoundation = accountCount > 0 && roleCount >= REQUIRED_FINANCE_ROLE_COUNT;
    if (accountCount === 0 && roleCount === 0) {
      await this.coa.provisionEmptyBusiness(businessId, { ...actor, reason });
      coaProvisioned = true;
    } else if (accountCount === 0 || roleCount < REQUIRED_FINANCE_ROLE_COUNT) {
      throw new ConflictException(
        "Finance chart is partially configured. Review Chart of Accounts and canonical role mappings instead of applying the default template.",
      );
    }

    const now = new Date();
    const fiscalYear = await this.prisma.fiscalYear.findFirst({
      where: {
        businessId,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
      orderBy: { startsAt: "desc" },
    });
    if (!fiscalYear) {
      throw new ConflictException("No system Fiscal Year covers the current date.");
    }

    let period = await this.prisma.financeAccountingPeriod.findFirst({
      where: {
        businessId,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
      orderBy: { startsAt: "desc" },
    });
    let periodCreated = false;
    if (!period) {
      const periodKey = this.buildAccountingPeriodKey(
        fiscalYear.name,
        fiscalYear.id,
      );
      if (!/^[A-Z0-9][A-Z0-9._-]{0,47}$/.test(periodKey)) {
        throw new ConflictException(
          `Finance generated an invalid internal accounting period key: ${periodKey}`,
        );
      }

      try {
        period = await this.periods.create(
          businessId,
          {
            fiscalYearId: fiscalYear.id,
            periodKey,
            name: `Fiscal Year ${fiscalYear.name}`,
            startsAt: fiscalYear.startsAt.toISOString(),
            endsAt: fiscalYear.endsAt.toISOString(),
          },
          { ...actor, reason },
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error ?? "");
        if (message.includes("Finance accounting period key must be")) {
          throw new ConflictException(
            `Finance runtime rejected a validated internal period key (${periodKey}). Restart the Backend so the current Finance setup runtime is loaded, then retry Complete foundation.`,
          );
        }
        throw error;
      }
      periodCreated = true;
    }

    const outlets = await this.prisma.outlet.findMany({
      where: { businessId, status: { not: OutletStatus.ARCHIVED } },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      select: { id: true, code: true, name: true },
    });
    let outletDimensionsCreated = 0;
    for (const outlet of outlets) {
      const exists = await this.prisma.financeDimension.findFirst({
        where: {
          businessId,
          type: FinanceDimensionType.OUTLET,
          sourceEntityId: outlet.id,
        },
        select: { id: true },
      });
      if (exists) continue;
      await this.dimensions.create(
        businessId,
        {
          type: FinanceDimensionType.OUTLET,
          code: outlet.code,
          name: outlet.name,
          sourceEntityId: outlet.id,
        },
        { ...actor, reason },
      );
      outletDimensionsCreated += 1;
    }

    await this.prisma.financeAuditEvent.create({
      data: {
        businessId,
        entityType: PRODUCTION_ENTITY,
        entityId: businessId,
        action: PREPARED_ACTION,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason,
        metadata: {
          coaProvisioned,
          accountCount: await this.prisma.financeAccount.count({ where: { businessId } }),
          roleMappingCount: await this.prisma.financeAccountRoleMap.count({ where: { businessId, isActive: true } }),
          accountingPeriodId: period.id,
          accountingPeriodKey: period.periodKey,
          periodCreated,
          outletDimensionsCreated,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      runtimeRevision: FINANCE_SETUP_RUNTIME_REVISION,
      prepared: true,
      resumedExistingFoundation,
      coaProvisioned,
      periodCreated,
      accountingPeriod: period,
      outletDimensionsCreated,
      status: await this.status(businessId),
    };
  }

  async activationPreview(businessId: string, cutoverAtInput?: string) {
    const cutoverAt = this.parseCutover(cutoverAtInput);
    const [historical, openingCount, migrationCount, activation] =
      await Promise.all([
        this.historicalEvidence(businessId, cutoverAt),
        this.prisma.financeOpeningBalanceBatch.count({
          where: { businessId, status: FinanceOpeningBalanceStatus.POSTED },
        }),
        this.prisma.financeMigrationBatch.count({
          where: { businessId, status: FinanceMigrationStatus.POSTED },
        }),
        this.bridge.isActivated(businessId),
      ]);
    const foundation = await this.foundationReady(businessId, cutoverAt);
    const cutoverEvidenceSatisfied =
      !historical.hasHistoricalOperationalEvidence ||
      openingCount > 0 ||
      migrationCount > 0;

    return {
      cutoverAt: cutoverAt.toISOString(),
      alreadyActivated: Boolean(activation),
      foundation,
      historical,
      postedOpeningBalanceCount: openingCount,
      postedMigrationCount: migrationCount,
      cutoverEvidenceSatisfied,
      canActivate:
        !activation &&
        foundation.ready &&
        cutoverEvidenceSatisfied,
      blockers: [
        ...foundation.blockers,
        ...(!cutoverEvidenceSatisfied
          ? [
              "Historical operational/fiscal evidence exists before the requested cutover. Post a controlled opening balance / migration batch before activating canonical Finance.",
            ]
          : []),
      ],
    };
  }

  async activate(
    businessId: string,
    input: { cutoverAt?: string; reason?: string },
    actor: FinanceProductionSetupActor = {},
  ) {
    const reason = String(input?.reason ?? actor.reason ?? "").trim();
    if (reason.length < 10) {
      throw new BadRequestException("Finance production activation requires a detailed reason of at least 10 characters.");
    }

    const existing = await this.bridge.isActivated(businessId);
    if (existing) {
      return {
        activated: true,
        idempotentReplay: true,
        activationId: existing.id,
        activatedAt: existing.createdAt,
        metadata: existing.metadata,
      };
    }

    const preview = await this.activationPreview(businessId, input?.cutoverAt);
    if (!preview.canActivate) {
      throw new ConflictException({
        code: "FINANCE_PRODUCTION_ACTIVATION_BLOCKED",
        message: "Finance production activation is blocked until the preview requirements are satisfied.",
        preview,
      });
    }

    const marker = await this.prisma.financeAuditEvent.create({
      data: {
        businessId,
        entityType: PRODUCTION_ENTITY,
        entityId: businessId,
        action: ACTIVATED_ACTION,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason,
        metadata: {
          cutoverAt: preview.cutoverAt,
          foundation: preview.foundation,
          historical: preview.historical,
          postedOpeningBalanceCount: preview.postedOpeningBalanceCount,
          postedMigrationCount: preview.postedMigrationCount,
          policy: "NO_SILENT_HISTORICAL_REWRITE",
        } as Prisma.InputJsonValue,
      },
    });

    const sync = await this.bridge.synchronizeBusiness(
      businessId,
      { ...actor, reason: "Initial post-activation operational bridge synchronization" },
      500,
    );

    return {
      activated: true,
      idempotentReplay: false,
      activationId: marker.id,
      activatedAt: marker.createdAt,
      cutoverAt: preview.cutoverAt,
      sync,
    };
  }

  private async foundationReady(businessId: string, cutoverAt: Date) {
    const [accounts, roles, periods, outlets, outletDimensions] = await Promise.all([
      this.prisma.financeAccount.count({ where: { businessId, status: "ACTIVE" } }),
      this.prisma.financeAccountRoleMap.count({ where: { businessId, isActive: true } }),
      this.prisma.financeAccountingPeriod.count({
        where: {
          businessId,
          status: "OPEN",
          startsAt: { lte: cutoverAt },
          endsAt: { gte: cutoverAt },
        },
      }),
      this.prisma.outlet.count({ where: { businessId, status: { not: OutletStatus.ARCHIVED } } }),
      this.prisma.financeDimension.count({
        where: { businessId, type: FinanceDimensionType.OUTLET, status: "ACTIVE" },
      }),
    ]);
    const blockers: string[] = [];
    if (accounts === 0) blockers.push("Chart of Accounts is not configured.");
    if (roles < REQUIRED_FINANCE_ROLE_COUNT) {
      blockers.push(
        `Canonical Finance account roles are incomplete (${roles}/${REQUIRED_FINANCE_ROLE_COUNT}).`,
      );
    }
    if (periods !== 1) blockers.push(`Exactly one OPEN Finance period must cover the cutover date (found ${periods}).`);
    if (outlets > 0 && outletDimensions < outlets) blockers.push("Every non-archived outlet must have an active Finance OUTLET dimension.");
    return {
      ready: blockers.length === 0,
      accounts,
      roles,
      requiredRoles: REQUIRED_FINANCE_ROLE_COUNT,
      openPeriodsCoveringCutover: periods,
      outlets,
      outletDimensions,
      blockers,
    };
  }

  private async historicalEvidence(businessId: string, cutoverAt: Date) {
    const [invoices, payments, ledgerEntries, inventoryMovements] = await Promise.all([
      this.prisma.taxInvoice.count({
        where: { businessId, finalizedAt: { lt: cutoverAt } },
      }),
      this.prisma.paymentReceipt.count({
        where: { businessId, receivedAt: { lt: cutoverAt } },
      }),
      this.prisma.ledgerEntry.count({
        where: { businessId, createdAt: { lt: cutoverAt } },
      }),
      this.prisma.inventoryStockMovement.count({
        where: { businessId, createdAt: { lt: cutoverAt } },
      }),
    ]);
    return {
      taxInvoicesBeforeCutover: invoices,
      paymentReceiptsBeforeCutover: payments,
      legacyLedgerEntriesBeforeCutover: ledgerEntries,
      inventoryMovementsBeforeCutover: inventoryMovements,
      hasHistoricalOperationalEvidence:
        invoices + payments + ledgerEntries + inventoryMovements > 0,
    };
  }

  private buildAccountingPeriodKey(
    fiscalYearName: string,
    fiscalYearId: string,
  ) {
    const yearParts = String(fiscalYearName ?? "").match(/[0-9]+/g) ?? [];
    const numericKey =
      yearParts.length >= 2
        ? `FY-${yearParts[0]}-${yearParts[1]}`
        : yearParts.length === 1
          ? `FY-${yearParts[0]}`
          : "";

    if (/^[A-Z0-9][A-Z0-9._-]{0,47}$/.test(numericKey)) {
      return numericKey;
    }

    const safeId = String(fiscalYearId ?? "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "")
      .slice(0, 32);

    const fallback = `FY-${safeId || "CURRENT"}`;
    if (!/^[A-Z0-9][A-Z0-9._-]{0,47}$/.test(fallback)) {
      throw new ConflictException(
        "Finance could not generate a safe internal accounting period key.",
      );
    }
    return fallback;
  }

  private parseCutover(value?: string) {
    if (!value?.trim()) return new Date();
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) {
      throw new BadRequestException("Finance cutoverAt must be a valid date/time.");
    }
    if (parsed.getTime() > Date.now() + 60_000) {
      throw new BadRequestException("Finance cutoverAt cannot be in the future.");
    }
    return parsed;
  }
}

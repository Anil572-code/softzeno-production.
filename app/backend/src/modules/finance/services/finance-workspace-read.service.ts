import { Injectable } from "@nestjs/common";
import {
  AccountingEventStatus,
  FinanceAccountStatus,
  FinanceAccountingPeriodStatus,
  FinanceJournalStatus,
  FinanceMigrationStatus,
  FinanceOpeningBalanceStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";

type AccountingEventReadQuery = {
  status?: AccountingEventStatus;
  sourceModule?: string;
  search?: string;
  limit?: number;
};

type FinanceAuditReadQuery = {
  entityType?: string;
  action?: string;
  limit?: number;
};

/**
 * Read-only presentation authority for the Finance workspace.
 *
 * This service intentionally reads Finance master/event/journal/audit tables and
 * the shared FiscalYear context only. It does not derive financial metrics from
 * POS, legacy Ledger, Payments, Inventory, or fiscal operational tables.
 */
@Injectable()
export class FinanceWorkspaceReadService {
  constructor(private readonly prisma: PrismaService) {}

  async getWorkspace(businessId: string) {
    const [
      business,
      activeFiscalYear,
      totalAccounts,
      activeAccounts,
      postingAccounts,
      totalRoleMappings,
      activeRoleMappings,
      dimensions,
      openPeriods,
      draftJournals,
      approvedJournals,
      postedJournals,
      reversedJournals,
      receivedEvents,
      failedEvents,
      postedEvents,
      reversedEvents,
      openingDrafts,
      openingReady,
      migrationDrafts,
      migrationReady,
      currentOpenPeriod,
      latestJournals,
      latestEvents,
      productionActivation,
    ] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, name: true },
      }),
      this.prisma.fiscalYear.findFirst({
        where: {
          businessId,
          isActive: true,
          startsAt: { lte: new Date() },
          endsAt: { gte: new Date() },
        },
        orderBy: { startsAt: "desc" },
        select: {
          id: true,
          name: true,
          startsAt: true,
          endsAt: true,
          isActive: true,
        },
      }),
      this.prisma.financeAccount.count({ where: { businessId } }),
      this.prisma.financeAccount.count({
        where: { businessId, status: FinanceAccountStatus.ACTIVE },
      }),
      this.prisma.financeAccount.count({
        where: {
          businessId,
          status: FinanceAccountStatus.ACTIVE,
          isPostingAccount: true,
        },
      }),
      this.prisma.financeAccountRoleMap.count({ where: { businessId } }),
      this.prisma.financeAccountRoleMap.count({
        where: { businessId, isActive: true },
      }),
      this.prisma.financeDimension.count({
        where: { businessId },
      }),
      this.prisma.financeAccountingPeriod.count({
        where: { businessId, status: FinanceAccountingPeriodStatus.OPEN },
      }),
      this.prisma.financeJournal.count({
        where: { businessId, status: FinanceJournalStatus.DRAFT },
      }),
      this.prisma.financeJournal.count({
        where: { businessId, status: FinanceJournalStatus.APPROVED },
      }),
      this.prisma.financeJournal.count({
        where: { businessId, status: FinanceJournalStatus.POSTED },
      }),
      this.prisma.financeJournal.count({
        where: { businessId, status: FinanceJournalStatus.REVERSED },
      }),
      this.prisma.accountingEvent.count({
        where: { businessId, status: AccountingEventStatus.RECEIVED },
      }),
      this.prisma.accountingEvent.count({
        where: { businessId, status: AccountingEventStatus.FAILED },
      }),
      this.prisma.accountingEvent.count({
        where: { businessId, status: AccountingEventStatus.POSTED },
      }),
      this.prisma.accountingEvent.count({
        where: { businessId, status: AccountingEventStatus.REVERSED },
      }),
      this.prisma.financeOpeningBalanceBatch.count({
        where: { businessId, status: FinanceOpeningBalanceStatus.DRAFT },
      }),
      this.prisma.financeOpeningBalanceBatch.count({
        where: {
          businessId,
          status: {
            in: [
              FinanceOpeningBalanceStatus.VALIDATED,
              FinanceOpeningBalanceStatus.APPROVED,
            ],
          },
        },
      }),
      this.prisma.financeMigrationBatch.count({
        where: { businessId, status: FinanceMigrationStatus.DRAFT },
      }),
      this.prisma.financeMigrationBatch.count({
        where: {
          businessId,
          status: {
            in: [
              FinanceMigrationStatus.VALIDATED,
              FinanceMigrationStatus.APPROVED,
            ],
          },
        },
      }),
      this.prisma.financeAccountingPeriod.findFirst({
        where: { businessId, status: FinanceAccountingPeriodStatus.OPEN },
        orderBy: [{ startsAt: "desc" }, { periodKey: "desc" }],
        include: {
          fiscalYear: {
            select: { id: true, name: true, startsAt: true, endsAt: true },
          },
        },
      }),
      this.prisma.financeJournal.findMany({
        where: { businessId },
        orderBy: [{ postingDate: "desc" }, { createdAt: "desc" }],
        take: 8,
        select: {
          id: true,
          journalNumber: true,
          type: true,
          status: true,
          postingDate: true,
          businessDate: true,
          description: true,
          totalDebit: true,
          totalCredit: true,
          sourceModule: true,
          sourceDocumentNumber: true,
          accountingPeriod: {
            select: { periodKey: true, name: true, status: true },
          },
        },
      }),
      this.prisma.accountingEvent.findMany({
        where: { businessId },
        orderBy: [{ acceptedAt: "desc" }, { id: "desc" }],
        take: 8,
        select: {
          id: true,
          eventId: true,
          eventType: true,
          sourceModule: true,
          sourceDocumentType: true,
          sourceDocumentNumber: true,
          grossAmount: true,
          status: true,
          postingDate: true,
          failureCode: true,
          failureMessage: true,
          acceptedAt: true,
        },
      }),
       this.prisma.financeAuditEvent.findFirst({
        where: {
          businessId,
          entityType: "FINANCE_PRODUCTION",
          action: "FINANCE_PRODUCTION_ACTIVATED",
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, createdAt: true, metadata: true, reason: true },
      }),
    ]);

    const accountTemplateReady =
      totalAccounts > 0 &&
      activeAccounts > 0 &&
      postingAccounts > 0;
    const roleMapReady = activeRoleMappings >= 32;
    const periodReady = openPeriods === 1;
    const eventPipelineHealthy = failedEvents === 0;

    return {
      generatedAt: new Date().toISOString(),
      business,
      activeFiscalYear,
      currentOpenPeriod,
      setup: {
        accountTemplateReady,
        roleMapReady,
        periodReady,
        eventPipelineHealthy,
        readyForControlledPosting:
          accountTemplateReady &&
          roleMapReady &&
          periodReady &&
          eventPipelineHealthy,
      },
      counts: {
        accounts: {
          total: totalAccounts,
          active: activeAccounts,
          posting: postingAccounts,
        },
        roleMappings: {
          total: totalRoleMappings,
          active: activeRoleMappings,
          expectedCanonical: 32,
        },
        dimensions,
        openPeriods,
        journals: {
          draft: draftJournals,
          approved: approvedJournals,
          posted: postedJournals,
          reversed: reversedJournals,
        },
        accountingEvents: {
          received: receivedEvents,
          failed: failedEvents,
          posted: postedEvents,
          reversed: reversedEvents,
        },
        openingBalances: {
          draft: openingDrafts,
          validatedOrApproved: openingReady,
        },
        migrations: {
          draft: migrationDrafts,
          validatedOrApproved: migrationReady,
        },
      },
      productionActivation: productionActivation
        ? {
            activated: true,
            activationId: productionActivation.id,
            activatedAt: productionActivation.createdAt,
            metadata: productionActivation.metadata,
            reason: productionActivation.reason,
          }
        : { activated: false },
      latestJournals,
      latestEvents,
    };
  }

  getAccountingEvents(
    businessId: string,
    query: AccountingEventReadQuery = {},
  ) {
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 250);
    const search = query.search?.trim();
    return this.prisma.accountingEvent.findMany({
      where: {
        businessId,
        status: query.status,
        sourceModule: query.sourceModule,
        ...(search
          ? {
              OR: [
                { eventId: { contains: search, mode: "insensitive" } },
                { eventType: { contains: search, mode: "insensitive" } },
                {
                  sourceDocumentType: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  sourceDocumentId: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  sourceDocumentNumber: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ acceptedAt: "desc" }, { id: "desc" }],
      take: limit,
      select: {
        id: true,
        eventId: true,
        schemaVersion: true,
        eventType: true,
        sourceModule: true,
        sourceDocumentType: true,
        sourceDocumentId: true,
        sourceDocumentNumber: true,
        businessDate: true,
        postingDate: true,
        currency: true,
        grossAmount: true,
        inputVatAmount: true,
        outputVatAmount: true,
        status: true,
        failureCode: true,
        failureMessage: true,
        reversesEventId: true,
        correctsEventId: true,
        acceptedAt: true,
        postedAt: true,
        reversedAt: true,
      },
    });
  }

  getAuditEvents(
    businessId: string,
    query: FinanceAuditReadQuery = {},
  ) {
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 250);
    return this.prisma.financeAuditEvent.findMany({
      where: {
        businessId,
        entityType: query.entityType,
        action: query.action,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: {
        id: true,
        entityType: true,
        entityId: true,
        action: true,
        actorUserId: true,
        actorName: true,
        reason: true,
        metadata: true,
        createdAt: true,
      },
    });
  }
}

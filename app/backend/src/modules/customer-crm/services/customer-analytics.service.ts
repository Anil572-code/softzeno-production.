import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  CustomerMarketingCampaignStatus,
  CustomerMarketingOfferStatus,
  CustomerStatus,
  Prisma,
  RewardEntitlementStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';

type CustomerCommercialRow = {
  id: string;
  customerNumber: number;
  displayName: string;
  phone: string | null;
  email: string | null;
  marketingConsent: boolean;
  createdAt: Date;
  invoiceCount: number;
  lifetimeSpend: Prisma.Decimal | number | string | null;
  lastVisitAt: Date | null;
};

@Injectable()
export class CustomerAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermissions: StaffPermissionService,
  ) {}


  /**
   * CRM-F1A: limited-user-safe financial summary.
   * Only counts FINALIZED invoices directly attributable to a permitted
   * BusinessDay outlet. Unattributed/inherited business-day records are
   * excluded rather than assigned to an arbitrary outlet.
   * Does not change the pre-existing business-wide analytics summary.
   */
  async outletSummary(user: {
    userId: string;
    businessId: string;
    role: string;
  }) {
    const businessId = String(user.businessId || '').trim();
    const userId = String(user.userId || '').trim();
    if (!businessId || !userId) {
      throw new ForbiddenException('CRM analytics requires an authenticated business.');
    }
    const businessOutlets = await this.prisma.outlet.findMany({
      where: { businessId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const permitted = await Promise.all(businessOutlets.map(async (outlet) => {
      const permissions = await this.staffPermissions.getEffectivePermissions(
        user, businessId, outlet.id,
      );
      return permissions.includes('*') || permissions.includes('crm.analytics.view')
        ? outlet : null;
    }));
    const authorizedOutlets = permitted.filter(
      (outlet): outlet is { id: string; name: string } => outlet !== null,
    );
    if (!authorizedOutlets.length) {
      throw new ForbiddenException('No authorized CRM analytics outlets.');
    }
    const outletIds = authorizedOutlets.map((outlet) => outlet.id);
    type OutletFinancialRow = {
      outletId: string;
      invoiceCount: number | bigint;
      identifiedCustomers: number | bigint;
      finalizedSpend: Prisma.Decimal | string;
    };
    const rows = await this.prisma.$queryRaw<OutletFinancialRow[]>(Prisma.sql`
      SELECT bd."outletId" AS "outletId",
             COUNT(DISTINCT ti."id")::int AS "invoiceCount",
             COUNT(DISTINCT o."customerId")::int AS "identifiedCustomers",
             COALESCE(SUM(ti."grandTotal"), 0) AS "finalizedSpend"
      FROM "TaxInvoice" ti
      JOIN "BusinessDay" bd
        ON bd."id" = ti."businessDayId"
       AND bd."businessId" = ti."businessId"
      JOIN "Order" o
        ON o."id" = ti."orderId"
       AND o."businessId" = ti."businessId"
      WHERE ti."businessId" = ${businessId}
        AND ti."status" = 'FINALIZED'
        AND bd."outletId" IN (${Prisma.join(outletIds)})
      GROUP BY bd."outletId"
    `);
    const byOutlet = new Map(rows.map((row) => [row.outletId, row]));
    return {
      scope: 'AUTHORIZED_OUTLETS',
      source: 'FINALIZED_TAX_INVOICE',
      currency: null, // Currency configuration belongs to business-level settings.
      excludesUnattributedBusinessDays: true,
      outlets: authorizedOutlets.map((outlet) => {
        const row = byOutlet.get(outlet.id);
        return {
          outletId: outlet.id,
          outletName: outlet.name,
          invoiceCount: Number(row?.invoiceCount || 0),
          identifiedCustomers: Number(row?.identifiedCustomers || 0),
          finalizedSpend: String(row?.finalizedSpend || 0),
        };
      }),
    };
  }

  async summary(businessId: string) {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const monthStarts = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      return date;
    });

    const [
      activeCustomers,
      archivedCustomers,
      mergedCustomers,
      newLast30,
      consented,
      commercialRows,
      loyaltyAccounts,
      rewardCustomers,
      tierMemberships,
      rewardGroups,
      campaignGroups,
      offerGroups,
    ] = await Promise.all([
      this.prisma.customer.count({
        where: { businessId, status: CustomerStatus.ACTIVE },
      }),
      this.prisma.customer.count({
        where: { businessId, status: CustomerStatus.ARCHIVED },
      }),
      this.prisma.customer.count({
        where: { businessId, status: CustomerStatus.MERGED },
      }),
      this.prisma.customer.count({
        where: {
          businessId,
          status: CustomerStatus.ACTIVE,
          createdAt: { gte: thirtyDaysAgo },
        },
      }),
      this.prisma.customer.count({
        where: {
          businessId,
          status: CustomerStatus.ACTIVE,
          marketingConsent: true,
        },
      }),
      this.prisma.$queryRaw<CustomerCommercialRow[]>(Prisma.sql`
        SELECT
          c."id",
          c."customerNumber",
          c."displayName",
          c."phone",
          c."email",
          c."marketingConsent",
          c."createdAt",
          COUNT(DISTINCT ti."id")::int AS "invoiceCount",
          COALESCE(SUM(CASE WHEN ti."id" IS NOT NULL THEN ti."grandTotal" ELSE 0 END), 0) AS "lifetimeSpend",
          MAX(CASE WHEN o."status" <> 'CANCELLED' THEN o."createdAt" ELSE NULL END) AS "lastVisitAt"
        FROM "Customer" c
        LEFT JOIN "Order" o
          ON o."businessId" = c."businessId"
         AND o."customerId" = c."id"
        LEFT JOIN "TaxInvoice" ti
          ON ti."businessId" = c."businessId"
         AND ti."orderId" = o."id"
         AND ti."status" = 'FINALIZED'
        WHERE c."businessId" = ${businessId}
          AND c."status" = 'ACTIVE'
        GROUP BY
          c."id",
          c."customerNumber",
          c."displayName",
          c."phone",
          c."email",
          c."marketingConsent",
          c."createdAt"
      `),
      this.prisma.customerLoyaltyAccount.findMany({
        where: { businessId },
        select: { customerId: true },
      }),
      this.prisma.customerRewardEntitlement.findMany({
        where: { businessId },
        distinct: ['customerId'],
        select: { customerId: true },
      }),
      this.prisma.customerLoyaltyTierMembership.findMany({
        where: { businessId },
        select: { customerId: true, tierId: true },
      }),
      this.prisma.customerRewardEntitlement.groupBy({
        by: ['status'],
        where: { businessId },
        _count: { _all: true },
      }),
      this.prisma.customerMarketingCampaign.groupBy({
        by: ['status'],
        where: { businessId },
        _count: { _all: true },
      }),
      this.prisma.customerMarketingOffer.groupBy({
        by: ['status'],
        where: { businessId },
        _count: { _all: true },
      }),
    ]);

    const commercial = commercialRows.map((row) => ({
      ...row,
      invoiceCount: Number(row.invoiceCount || 0),
      lifetimeSpend: Number(row.lifetimeSpend || 0),
      lastVisitAt: row.lastVisitAt ? new Date(row.lastVisitAt) : null,
      createdAt: new Date(row.createdAt),
    }));

    const repeatCustomers = commercial.filter((row) => row.invoiceCount >= 2).length;
    const totalLifetimeSpend = commercial.reduce(
      (sum, row) => sum + row.lifetimeSpend,
      0,
    );
    const payingCustomers = commercial.filter((row) => row.invoiceCount > 0).length;

    const atRiskRows = commercial
      .filter(
        (row) =>
          row.lastVisitAt &&
          row.lastVisitAt.getTime() < thirtyDaysAgo.getTime(),
      )
      .sort(
        (a, b) =>
          (a.lastVisitAt?.getTime() || 0) -
          (b.lastVisitAt?.getTime() || 0),
      );

    const topCustomers = commercial
      .filter((row) => row.lifetimeSpend > 0)
      .sort((a, b) => b.lifetimeSpend - a.lifetimeSpend)
      .slice(0, 10)
      .map((row) => ({
        id: row.id,
        customerCode: `CUS-${String(row.customerNumber).padStart(6, '0')}`,
        displayName: row.displayName,
        phone: row.phone,
        email: row.email,
        lifetimeSpend: row.lifetimeSpend,
        invoiceCount: row.invoiceCount,
        lastVisitAt: row.lastVisitAt?.toISOString() || null,
      }));

    const atRiskCustomers = atRiskRows.slice(0, 10).map((row) => ({
      id: row.id,
      customerCode: `CUS-${String(row.customerNumber).padStart(6, '0')}`,
      displayName: row.displayName,
      phone: row.phone,
      lifetimeSpend: row.lifetimeSpend,
      lastVisitAt: row.lastVisitAt?.toISOString() || null,
    }));

    const loyaltyCustomerIds = new Set<string>([
      ...loyaltyAccounts.map((row) => row.customerId),
      ...rewardCustomers.map((row) => row.customerId),
      ...tierMemberships.map((row) => row.customerId),
    ]);

    const tierGroups = new Map<string, number>();
    tierMemberships.forEach((row) => {
      tierGroups.set(row.tierId, (tierGroups.get(row.tierId) || 0) + 1);
    });

    const tierIds = [...tierGroups.keys()];
    const tiers = tierIds.length
      ? await this.prisma.customerLoyaltyTier.findMany({
          where: { businessId, id: { in: tierIds } },
          select: { id: true, code: true, name: true, rank: true },
        })
      : [];

    const tierDistribution = tiers
      .map((tier) => ({
        tierId: tier.id,
        code: tier.code,
        name: tier.name,
        rank: tier.rank,
        members: tierGroups.get(tier.id) || 0,
      }))
      .sort((a, b) => a.rank - b.rank);

    const monthCounts = await Promise.all(
      monthStarts.map(async (start, index) => {
        const end =
          index === monthStarts.length - 1
            ? new Date(now.getFullYear(), now.getMonth() + 1, 1)
            : monthStarts[index + 1];

        const count = await this.prisma.customer.count({
          where: {
            businessId,
            createdAt: { gte: start, lt: end },
          },
        });

        return {
          month: start.toISOString().slice(0, 7),
          label: start.toLocaleString('en', { month: 'short' }),
          count,
        };
      }),
    );

    const rewardCounts = Object.fromEntries(
      Object.values(RewardEntitlementStatus).map((status) => [status, 0]),
    ) as Record<string, number>;
    rewardGroups.forEach((row) => {
      rewardCounts[row.status] = row._count._all;
    });

    const campaignCounts = Object.fromEntries(
      Object.values(CustomerMarketingCampaignStatus).map((status) => [status, 0]),
    ) as Record<string, number>;
    campaignGroups.forEach((row) => {
      campaignCounts[row.status] = row._count._all;
    });

    const offerCounts = Object.fromEntries(
      Object.values(CustomerMarketingOfferStatus).map((status) => [status, 0]),
    ) as Record<string, number>;
    offerGroups.forEach((row) => {
      offerCounts[row.status] = row._count._all;
    });

    return {
      generatedAt: now.toISOString(),
      customerHealth: {
        active: activeCustomers,
        archived: archivedCustomers,
        merged: mergedCustomers,
        newLast30,
        repeatCustomers,
        repeatRate:
          activeCustomers > 0
            ? Number(((repeatCustomers / activeCustomers) * 100).toFixed(2))
            : 0,
        payingCustomers,
        atRisk30d: atRiskRows.length,
      },
      commercial: {
        totalLifetimeSpend: Number(totalLifetimeSpend.toFixed(2)),
        averageSpendPerActiveCustomer:
          activeCustomers > 0
            ? Number((totalLifetimeSpend / activeCustomers).toFixed(2))
            : 0,
        averageSpendPerPayingCustomer:
          payingCustomers > 0
            ? Number((totalLifetimeSpend / payingCustomers).toFixed(2))
            : 0,
      },
      marketingReadiness: {
        consentedCustomers: consented,
        consentRate:
          activeCustomers > 0
            ? Number(((consented / activeCustomers) * 100).toFixed(2))
            : 0,
        outboundTransport: {
          available: false,
          mode: 'ADAPTER_REQUIRED',
        },
      },
      loyalty: {
        participatingCustomers: loyaltyCustomerIds.size,
        participationRate:
          activeCustomers > 0
            ? Number(((loyaltyCustomerIds.size / activeCustomers) * 100).toFixed(2))
            : 0,
        rewardCounts,
        tierDistribution,
      },
      marketing: {
        campaignCounts,
        offerCounts,
      },
      growth: monthCounts,
      topCustomers,
      atRiskCustomers,
    };
  }
}

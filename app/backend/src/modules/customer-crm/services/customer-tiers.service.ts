import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerTierMembershipSource,
  CustomerTierQualificationType,
  OrderStatus,
  Prisma,
  TaxInvoiceStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  CreateCustomerTierDto,
  UpdateCustomerTierDto,
} from '../dto/customer-tier.dto';

@Injectable()
export class CustomerTiersService {
  constructor(private readonly prisma: PrismaService) {}

  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }

  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
  }

  private async acquireLocks(
    tx: Prisma.TransactionClient,
    keys: string[],
  ) {
    for (const key of [...new Set(keys.filter(Boolean))].sort()) {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${key}))
        )
        SELECT 1::int AS "acquired"
        FROM advisory_lock
      `);
    }
  }

  private normalizeCode(value: string) {
    return this.cleanText(value)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  private async createAudit(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      tierId?: string | null;
      customerId?: string | null;
      actorUserId?: string | null;
      action: string;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.customerLoyaltyTierAuditEvent.create({
      data: {
        businessId: args.businessId,
        tierId: args.tierId || null,
        customerId: args.customerId || null,
        actorUserId: args.actorUserId || null,
        action: args.action,
        reason: args.reason || null,
        beforeState:
          args.beforeState === undefined ? undefined : this.json(args.beforeState),
        afterState:
          args.afterState === undefined ? undefined : this.json(args.afterState),
        metadata:
          args.metadata === undefined ? undefined : this.json(args.metadata),
      },
    });
  }

  private serializeTier<T extends { threshold: Prisma.Decimal; pointMultiplier: Prisma.Decimal }>(
    tier: T,
  ) {
    return {
      ...tier,
      threshold: tier.threshold.toFixed(2),
      pointMultiplier: tier.pointMultiplier.toFixed(2),
    };
  }

  private async requireTier(businessId: string, tierId: string) {
    const tier = await this.prisma.customerLoyaltyTier.findFirst({
      where: { id: tierId, businessId },
      include: { _count: { select: { memberships: true } } },
    });
    if (!tier) throw new NotFoundException('Customer tier not found.');
    return tier;
  }

  async list(businessId: string) {
    const tiers = await this.prisma.customerLoyaltyTier.findMany({
      where: { businessId },
      orderBy: [{ isActive: 'desc' }, { rank: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { memberships: true } } },
    });

    return tiers.map((tier) => this.serializeTier(tier));
  }

  async membershipForCustomer(
    businessId: string,
    customerId: string,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found.');
    }

    const membership =
      await this.prisma.customerLoyaltyTierMembership.findUnique({
        where: { customerId },
        include: { tier: true },
      });

    if (!membership || membership.businessId !== businessId) {
      return null;
    }

    return {
      ...membership,
      qualificationValue: membership.qualificationValue.toFixed(2),
      tier: this.serializeTier(membership.tier),
    };
  }

  async create(
    businessId: string,
    actorUserId: string,
    dto: CreateCustomerTierDto,
  ) {
    const name = this.cleanText(dto.name);
    if (name.length < 2) {
      throw new BadRequestException('Tier name must be at least 2 characters.');
    }

    const code =
      this.normalizeCode(dto.code || '') ||
      this.normalizeCode(name) ||
      `TIER-${Date.now()}`;

    const threshold = new Prisma.Decimal(dto.threshold);
    const multiplier = new Prisma.Decimal(dto.pointMultiplier ?? 1);

    if (threshold.lessThan(0)) {
      throw new BadRequestException('Tier threshold cannot be negative.');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`crm:tiers:${businessId}`]);

      const [codeCollision, rankCollision] = await Promise.all([
        tx.customerLoyaltyTier.findFirst({
          where: { businessId, code },
          select: { id: true },
        }),
        tx.customerLoyaltyTier.findFirst({
          where: { businessId, rank: dto.rank, isActive: true },
          select: { id: true, name: true },
        }),
      ]);

      if (codeCollision) {
        throw new ConflictException({
          code: 'CUSTOMER_TIER_CODE_EXISTS',
          message: 'A tier with this code already exists.',
        });
      }

      if (rankCollision) {
        throw new ConflictException({
          code: 'CUSTOMER_TIER_RANK_EXISTS',
          message: `Active tier rank ${dto.rank} is already used by ${rankCollision.name}.`,
        });
      }

      const tier = await tx.customerLoyaltyTier.create({
        data: {
          businessId,
          code,
          name,
          description: this.cleanText(dto.description) || null,
          rank: dto.rank,
          qualificationType: dto.qualificationType,
          threshold,
          pointMultiplier: multiplier,
          benefits:
            dto.benefits === undefined ? undefined : this.json(dto.benefits),
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        tierId: tier.id,
        actorUserId,
        action: 'CUSTOMER_TIER_CREATED',
        afterState: tier,
      });

      return this.serializeTier(tier);
    });
  }

  async update(
    businessId: string,
    actorUserId: string,
    tierId: string,
    dto: UpdateCustomerTierDto,
  ) {
    const current = await this.requireTier(businessId, tierId);
    if (!current.isActive) {
      throw new ConflictException('Archived tiers cannot be edited.');
    }

    const name =
      dto.name === undefined ? current.name : this.cleanText(dto.name);
    if (name.length < 2) {
      throw new BadRequestException('Tier name must be at least 2 characters.');
    }

    const rank = dto.rank ?? current.rank;
    const threshold =
      dto.threshold === undefined
        ? current.threshold
        : new Prisma.Decimal(dto.threshold);
    const multiplier =
      dto.pointMultiplier === undefined
        ? current.pointMultiplier
        : new Prisma.Decimal(dto.pointMultiplier);

    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`crm:tiers:${businessId}`]);

      const rankCollision = await tx.customerLoyaltyTier.findFirst({
        where: {
          businessId,
          rank,
          isActive: true,
          id: { not: tierId },
        },
        select: { id: true, name: true },
      });

      if (rankCollision) {
        throw new ConflictException({
          code: 'CUSTOMER_TIER_RANK_EXISTS',
          message: `Active tier rank ${rank} is already used by ${rankCollision.name}.`,
        });
      }

      const updated = await tx.customerLoyaltyTier.update({
        where: { id: tierId },
        data: {
          name,
          ...(dto.description !== undefined
            ? { description: this.cleanText(dto.description) || null }
            : {}),
          rank,
          qualificationType:
            dto.qualificationType ?? current.qualificationType,
          threshold,
          pointMultiplier: multiplier,
          ...(dto.benefits !== undefined
            ? { benefits: this.json(dto.benefits) }
            : {}),
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        tierId,
        actorUserId,
        action: 'CUSTOMER_TIER_UPDATED',
        beforeState: current,
        afterState: updated,
      });

      return this.serializeTier(updated);
    });
  }

  async archive(
    businessId: string,
    actorUserId: string,
    tierId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('Archive reason is required.');
    }

    const current = await this.requireTier(businessId, tierId);
    if (!current.isActive) return this.serializeTier(current);

    const manualMembership = await this.prisma.customerLoyaltyTierMembership.findFirst({
      where: {
        businessId,
        tierId,
        source: CustomerTierMembershipSource.MANUAL,
      },
      select: { id: true },
    });

    if (manualMembership) {
      throw new ConflictException({
        code: 'CUSTOMER_TIER_MANUAL_MEMBERSHIP_BLOCKS_ARCHIVE',
        message:
          'Reassign manually overridden customers before archiving this tier.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`crm:tiers:${businessId}`]);

      const affected = await tx.customerLoyaltyTierMembership.findMany({
        where: { businessId, tierId },
        select: { customerId: true },
      });

      const updated = await tx.customerLoyaltyTier.update({
        where: { id: tierId },
        data: {
          isActive: false,
          archivedAt: new Date(),
          archivedByUserId: actorUserId,
          archiveReason: cleanReason,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        tierId,
        actorUserId,
        action: 'CUSTOMER_TIER_ARCHIVED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      for (const row of affected) {
        await this.recalculateCustomerInTransaction(
          tx,
          businessId,
          row.customerId,
          actorUserId,
          'Tier archived; automatic membership recalculated.',
        );
      }

      return this.serializeTier(updated);
    });
  }

  private async metricsInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
  ) {
    const invoiceWhere: Prisma.TaxInvoiceWhereInput = {
      businessId,
      status: TaxInvoiceStatus.FINALIZED,
      order: {
        customerId,
        status: { in: [OrderStatus.SETTLED, OrderStatus.COMPLETED] },
      },
    };

    const [payableAggregate, legacyFiscalAggregate, visits, account] =
      await Promise.all([
        tx.taxInvoice.aggregate({
          where: invoiceWhere,
          _sum: { customerPayableAmount: true },
        }),
        tx.taxInvoice.aggregate({
          where: {
            ...invoiceWhere,
            customerPayableAmount: null,
          },
          _sum: { grandTotal: true },
        }),
        tx.order.count({
        where: {
          businessId,
          customerId,
          status: { in: [OrderStatus.SETTLED, OrderStatus.COMPLETED] },
        },
      }),
      tx.customerLoyaltyAccount.findFirst({
        where: { businessId, customerId },
        select: { lifetimeEarned: true },
      }),
    ]);

    const lifetimeSpend = new Prisma.Decimal(
      payableAggregate._sum.customerPayableAmount ?? 0,
    ).plus(
      new Prisma.Decimal(legacyFiscalAggregate._sum.grandTotal ?? 0),
    );

    return {
      lifetimeSpend,
      visits,
      lifetimePoints: account?.lifetimeEarned ?? 0,
    };
  }

  private metricFor(
    qualificationType: CustomerTierQualificationType,
    metrics: {
      lifetimeSpend: Prisma.Decimal;
      visits: number;
      lifetimePoints: number;
    },
  ) {
    if (qualificationType === CustomerTierQualificationType.LIFETIME_SPEND) {
      return metrics.lifetimeSpend;
    }
    if (qualificationType === CustomerTierQualificationType.VISITS) {
      return new Prisma.Decimal(metrics.visits);
    }
    return new Prisma.Decimal(metrics.lifetimePoints);
  }

  async recalculateCustomerInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
    actorUserId?: string | null,
    reason = 'Automatic tier qualification evaluation.',
  ) {
    await this.acquireLocks(tx, [
      `crm:tiers:${businessId}`,
      `crm:tier-membership:${businessId}:${customerId}`,
    ]);

    const customer = await tx.customer.findFirst({
      where: { id: customerId, businessId, status: 'ACTIVE' },
      select: { id: true },
    });

    if (!customer) {
      return { changed: false, membership: null, reason: 'Customer is not active.' };
    }

    const existing = await tx.customerLoyaltyTierMembership.findUnique({
      where: { customerId },
      include: { tier: true },
    });

    if (existing?.source === CustomerTierMembershipSource.MANUAL) {
      return {
        changed: false,
        membership: existing,
        reason: 'Manual tier override remains authoritative.',
      };
    }

    const tiers = await tx.customerLoyaltyTier.findMany({
      where: { businessId, isActive: true },
      orderBy: [{ rank: 'desc' }, { createdAt: 'asc' }],
    });

    const metrics = await this.metricsInTransaction(tx, businessId, customerId);

    const qualified = tiers.find((tier) =>
      this.metricFor(tier.qualificationType, metrics).greaterThanOrEqualTo(
        tier.threshold,
      ),
    );

    if (!qualified) {
      if (!existing) {
        return { changed: false, membership: null, metrics };
      }

      await tx.customerLoyaltyTierMembership.delete({
        where: { id: existing.id },
      });

      await this.createAudit(tx, {
        businessId,
        tierId: existing.tierId,
        customerId,
        actorUserId,
        action: 'CUSTOMER_TIER_MEMBERSHIP_REMOVED',
        reason,
        beforeState: existing,
        metadata: metrics,
      });

      return { changed: true, membership: null, metrics };
    }

    const qualificationValue = this.metricFor(
      qualified.qualificationType,
      metrics,
    );

    if (existing?.tierId === qualified.id) {
      const refreshed = await tx.customerLoyaltyTierMembership.update({
        where: { id: existing.id },
        data: {
          qualificationValue,
          evaluatedAt: new Date(),
          reason,
        },
        include: { tier: true },
      });

      return { changed: false, membership: refreshed, metrics };
    }

    const membership = existing
      ? await tx.customerLoyaltyTierMembership.update({
          where: { id: existing.id },
          data: {
            tierId: qualified.id,
            qualificationValue,
            source: CustomerTierMembershipSource.AUTOMATIC,
            assignedAt: new Date(),
            evaluatedAt: new Date(),
            reason,
          },
          include: { tier: true },
        })
      : await tx.customerLoyaltyTierMembership.create({
          data: {
            businessId,
            customerId,
            tierId: qualified.id,
            qualificationValue,
            source: CustomerTierMembershipSource.AUTOMATIC,
            reason,
          },
          include: { tier: true },
        });

    await this.createAudit(tx, {
      businessId,
      tierId: qualified.id,
      customerId,
      actorUserId,
      action: existing
        ? 'CUSTOMER_TIER_MEMBERSHIP_CHANGED'
        : 'CUSTOMER_TIER_MEMBERSHIP_ASSIGNED',
      reason,
      beforeState: existing,
      afterState: membership,
      metadata: metrics,
    });

    return { changed: true, membership, metrics };
  }

  async recalculateCustomer(
    businessId: string,
    customerId: string,
    actorUserId?: string | null,
  ) {
    return this.prisma.$transaction((tx) =>
      this.recalculateCustomerInTransaction(
        tx,
        businessId,
        customerId,
        actorUserId,
      ),
    );
  }

  async recalculateAll(
    businessId: string,
    actorUserId: string,
    limit = 500,
  ) {
    const customers = await this.prisma.customer.findMany({
      where: { businessId, status: 'ACTIVE' },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 1000),
    });

    let changed = 0;
    for (const customer of customers) {
      const result = await this.recalculateCustomer(
        businessId,
        customer.id,
        actorUserId,
      );
      if (result.changed) changed += 1;
    }

    return {
      evaluated: customers.length,
      changed,
    };
  }

  async pointMultiplierForCustomerInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
  ) {
    const membership = await tx.customerLoyaltyTierMembership.findFirst({
      where: { businessId, customerId },
      include: { tier: true },
    });

    if (!membership?.tier?.isActive) {
      return new Prisma.Decimal(1);
    }

    return membership.tier.pointMultiplier;
  }

  async audit(businessId: string, tierId?: string) {
    return this.prisma.customerLoyaltyTierAuditEvent.findMany({
      where: {
        businessId,
        ...(tierId ? { tierId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }
}

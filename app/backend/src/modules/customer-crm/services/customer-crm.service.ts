import { createHash } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerStatus,
  LoyaltySourceType,
  LoyaltyTransactionType,
  OrderStatus,
  Prisma,
  TaxInvoiceStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateCustomerDto } from '../dto/create-customer.dto';
import { CustomerQueryDto } from '../dto/customer-query.dto';
import { MergeCustomerDto } from '../dto/merge-customer.dto';
import { UpdateCustomerDto } from '../dto/update-customer.dto';
import { CustomerLoyaltyService } from './customer-loyalty.service';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';

@Injectable()
export class CustomerCrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customerLoyaltyService: CustomerLoyaltyService,
  ) {}

  /**
   * null means authenticated business OWNER (full business scope); otherwise
   * the list contains only active outlet assignments granting crm.view.
   * Never accept an outlet list supplied by the client.
   */
  async authorizedCommercialOutletScope(user: {
    userId: string;
    businessId: string;
    role: string;
  }): Promise<string[] | null> {
    if (!user.userId || !user.businessId) {
      throw new ForbiddenException('Authenticated business and user are required.');
    }
    if (user.role === 'OWNER') {
      return null;
    }
    const accesses = await this.prisma.userOutletAccess.findMany({
      where: {
        userId: user.userId,
        businessId: user.businessId,
        isActive: true,
        outlet: { businessId: user.businessId },
      },
      select: { outletId: true, permissions: true, role: true },
    });
    const outletIds = Array.from(new Set(accesses
      .filter((access) => access.role === 'OWNER' || hasPermission(access.permissions, 'crm.view'))
      .map((access) => access.outletId)));
    if (outletIds.length === 0) {
      throw new ForbiddenException('No authorized CRM outlets for this account.');
    }
    return outletIds;
  }

  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }

  private normalizeName(value: unknown) {
    return this.cleanText(value)
      .replace(/\s+/g, ' ')
      .toLocaleLowerCase();
  }

  private normalizeEmail(value: unknown) {
    const email = this.cleanText(value).toLocaleLowerCase();
    return email || null;
  }

  private normalizePhone(value: unknown) {
    const raw = this.cleanText(value);
    if (!raw) {
      return null;
    }

    let digits = raw.replace(/\D+/g, '');

    if (digits.startsWith('00977')) {
      digits = digits.slice(2);
    }

    if (digits.length === 10 && digits.startsWith('9')) {
      digits = `977${digits}`;
    }

    if (digits.length < 7 || digits.length > 18) {
      throw new BadRequestException(
        'Customer phone number is not valid.',
      );
    }

    return digits;
  }

  private normalizeTags(tags?: string[]) {
    if (!tags?.length) {
      return [];
    }

    return Array.from(
      new Set(
        tags
          .map((tag) => this.cleanText(tag))
          .filter(Boolean),
      ),
    ).slice(0, 30);
  }

  private jsonSnapshot(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(
      JSON.stringify(value),
    ) as Prisma.InputJsonValue;
  }

  private customerCode(customerNumber: number) {
    return `CUS-${String(customerNumber).padStart(6, '0')}`;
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

  private identityLockKeys(
    businessId: string,
    normalizedPhone: string | null,
    normalizedEmail: string | null,
  ) {
    return [
      normalizedPhone
        ? `customer:identity:phone:${businessId}:${normalizedPhone}`
        : '',
      normalizedEmail
        ? `customer:identity:email:${businessId}:${normalizedEmail}`
        : '',
    ].filter(Boolean);
  }

  private async assertIdentityAvailable(
    tx: Prisma.TransactionClient,
    businessId: string,
    normalizedPhone: string | null,
    normalizedEmail: string | null,
    excludeCustomerId?: string,
  ) {
    const identityOr: Prisma.CustomerWhereInput[] = [];

    if (normalizedPhone) {
      identityOr.push({ normalizedPhone });
    }

    if (normalizedEmail) {
      identityOr.push({ normalizedEmail });
    }

    if (!identityOr.length) {
      return;
    }

    const duplicate = await tx.customer.findFirst({
      where: {
        businessId,
        ...(excludeCustomerId
          ? { id: { not: excludeCustomerId } }
          : {}),
        OR: identityOr,
      },
      select: {
        id: true,
        customerNumber: true,
        displayName: true,
        normalizedPhone: true,
        normalizedEmail: true,
        status: true,
      },
    });

    if (!duplicate) {
      return;
    }

    throw new ConflictException({
      code: 'CUSTOMER_IDENTITY_ALREADY_EXISTS',
      customerId: duplicate.id,
      customerCode: this.customerCode(
        duplicate.customerNumber,
      ),
      customerName: duplicate.displayName,
      customerStatus: duplicate.status,
      message:
        'A canonical customer already uses this phone or email. Use the existing customer or merge duplicate identities.',
    });
  }

  private async createAudit(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      customerId: string;
      actorUserId?: string | null;
      action: string;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.customerAuditEvent.create({
      data: {
        businessId: args.businessId,
        customerId: args.customerId,
        actorUserId: args.actorUserId || null,
        action: args.action,
        reason: args.reason || null,
        beforeState:
          args.beforeState === undefined
            ? undefined
            : this.jsonSnapshot(args.beforeState),
        afterState:
          args.afterState === undefined
            ? undefined
            : this.jsonSnapshot(args.afterState),
        metadata:
          args.metadata === undefined
            ? undefined
            : this.jsonSnapshot(args.metadata),
      },
    });
  }

  private serializeCustomer<T extends {
    customerNumber: number;
    dateOfBirth?: Date | null;
    anniversary?: Date | null;
    marketingConsentAt?: Date | null;
    archivedAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>(customer: T) {
    return {
      ...customer,
      customerCode: this.customerCode(
        customer.customerNumber,
      ),
      dateOfBirth:
        customer.dateOfBirth?.toISOString() ?? null,
      anniversary:
        customer.anniversary?.toISOString() ?? null,
      marketingConsentAt:
        customer.marketingConsentAt?.toISOString() ?? null,
      archivedAt:
        customer.archivedAt?.toISOString() ?? null,
      createdAt: customer.createdAt.toISOString(),
      updatedAt: customer.updatedAt.toISOString(),
    };
  }

  async list(
    businessId: string,
    query: CustomerQueryDto,
  ) {
    const page = Math.max(1, Number(query.page || 1) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number(query.limit || 25) || 25),
    );
    const q = this.cleanText(query.q);
    const normalizedQueryPhone = q
      ? q.replace(/\D+/g, '')
      : '';

    const where: Prisma.CustomerWhereInput = {
      businessId,
      status: query.status ?? CustomerStatus.ACTIVE,
      ...(q
        ? {
            OR: [
              {
                displayName: {
                  contains: q,
                  mode: 'insensitive',
                },
              },
              {
                normalizedName: {
                  contains: q.toLocaleLowerCase(),
                },
              },
              {
                phone: {
                  contains: q,
                  mode: 'insensitive',
                },
              },
              ...(normalizedQueryPhone
                ? [
                    {
                      normalizedPhone: {
                        contains: normalizedQueryPhone,
                      },
                    } as Prisma.CustomerWhereInput,
                  ]
                : []),
              {
                email: {
                  contains: q,
                  mode: 'insensitive',
                },
              },
              {
                panOrVat: {
                  contains: q,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [total, customers] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy: [
          { updatedAt: 'desc' },
          { customerNumber: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: customers.map((customer) =>
        this.serializeCustomer(customer),
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(
          1,
          Math.ceil(total / limit),
        ),
      },
    };
  }

  async lookup(businessId: string, q?: string) {
    const term = this.cleanText(q);

    if (term.length < 2) {
      return [];
    }

    const normalizedPhone = term.replace(/\D+/g, '');

    const customers = await this.prisma.customer.findMany({
      where: {
        businessId,
        status: CustomerStatus.ACTIVE,
        OR: [
          {
            displayName: {
              contains: term,
              mode: 'insensitive',
            },
          },
          {
            email: {
              contains: term,
              mode: 'insensitive',
            },
          },
          {
            phone: {
              contains: term,
              mode: 'insensitive',
            },
          },
          ...(normalizedPhone
            ? [
                {
                  normalizedPhone: {
                    contains: normalizedPhone,
                  },
                } as Prisma.CustomerWhereInput,
              ]
            : []),
        ],
      },
      orderBy: [
        { updatedAt: 'desc' },
        { customerNumber: 'desc' },
      ],
      take: 20,
    });

    return customers.map((customer) =>
      this.serializeCustomer(customer),
    );
  }

  async get(
    businessId: string,
    customerId: string,
    authorizedOutletIds: string[] | null = null,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: {
        id: customerId,
        businessId,
      },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const [
      orderCount,
      reservationCount,
      invoiceSummary,
      lastOrder,
    ] = await Promise.all([
      this.prisma.order.count({
        where: {
          businessId,
          customerId,
          ...(authorizedOutletIds ? { outletId: { in: authorizedOutletIds } } : {}),
          status: {
            not: OrderStatus.CANCELLED,
          },
        },
      }),
      this.prisma.tableReservation.count({
        where: {
          businessId,
          customerId,
          ...(authorizedOutletIds ? { table: { outletId: { in: authorizedOutletIds } } } : {}),
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: {
          businessId,
          status: TaxInvoiceStatus.FINALIZED,
          order: {
            customerId,
            ...(authorizedOutletIds ? { outletId: { in: authorizedOutletIds } } : {}),
          },
        },
        _count: {
          _all: true,
        },
        _sum: {
          grandTotal: true,
        },
      }),
      this.prisma.order.findFirst({
        where: {
          businessId,
          customerId,
          ...(authorizedOutletIds ? { outletId: { in: authorizedOutletIds } } : {}),
          status: {
            not: OrderStatus.CANCELLED,
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        select: {
          createdAt: true,
        },
      }),
    ]);

    return {
      ...this.serializeCustomer(customer),
      metrics: {
        orderCount,
        reservationCount,
        finalizedInvoiceCount:
          invoiceSummary._count._all,
        lifetimeSpend: Number(
          invoiceSummary._sum.grandTotal || 0,
        ),
        lastVisitAt:
          lastOrder?.createdAt.toISOString() ?? null,
      },
    };
  }

  async history(
    businessId: string,
    customerId: string,
    authorizedOutletIds: string[] | null = null,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const invoices = await this.prisma.taxInvoice.findMany({
      where: {
        businessId,
        status: TaxInvoiceStatus.FINALIZED,
        order: {
          customerId,
          ...(authorizedOutletIds ? { outletId: { in: authorizedOutletIds } } : {}),
        },
      },
      orderBy: { finalizedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        invoiceCode: true,
        orderId: true,
        subtotal: true,
        discountAmount: true,
        vatAmount: true,
        grandTotal: true,
        finalizedAt: true,
        items: {
          orderBy: { createdAt: 'asc' },
          take: 8,
          select: {
            id: true,
            itemName: true,
            quantity: true,
            totalPrice: true,
          },
        },
      },
    });

    return {
      customerId,
      invoices: invoices.map((invoice) => ({
        ...invoice,
        subtotal: invoice.subtotal.toFixed(2),
        discountAmount: invoice.discountAmount.toFixed(2),
        vatAmount: invoice.vatAmount.toFixed(2),
        grandTotal: invoice.grandTotal.toFixed(2),
        items: invoice.items.map((item) => ({
          ...item,
          totalPrice: item.totalPrice.toFixed(2),
        })),
      })),
    };
  }

  // Business-wide, non-financial relationship journal. The existing append-only
  // customer audit table is deliberately reused for these human-entered notes.
  // Never treat these entries as verified visits, purchases or loyalty evidence.
  async listInteractions(businessId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId }, select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const events = await this.prisma.customerAuditEvent.findMany({
      where: { businessId, customerId, action: 'CRM_INTERACTION_RECORDED' },
      select: { id: true, createdAt: true, afterState: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
    });
    return events.map((event) => ({ id: event.id, createdAt: event.createdAt, ...this.interactionContent(event.afterState) }));
  }

  private interactionContent(value: Prisma.JsonValue) {
    const data: Prisma.JsonObject = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return { kind: typeof data.kind === 'string' ? data.kind : 'NOTE', note: typeof data.note === 'string' ? data.note : '' };
  }

  async recordInteraction(businessId: string, actorUserId: string, customerId: string, body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || !actorUserId || !businessId) {
      throw new BadRequestException('Invalid activity request.');
    }
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => !['kind', 'note', 'requestId'].includes(key))) {
      throw new BadRequestException('Unexpected activity field.');
    }
    const kind = input.kind;
    const note = typeof input.note === 'string' ? input.note.trim() : '';
    const requestId = input.requestId;
    if (typeof kind !== 'string' || !['NOTE', 'VISIT', 'CALL', 'MESSAGE'].includes(kind) ||
        typeof input.note !== 'string' || note.length > 1000 || (!note && kind !== 'VISIT') ||
        typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId)) {
      throw new BadRequestException('Choose an activity and enter a valid note (up to 1,000 characters).');
    }
    const id = 'crm-interaction-' + createHash('sha256').update(JSON.stringify([businessId, customerId, actorUserId, requestId])).digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`]);
      const customer = await tx.customer.findFirst({ where: { businessId, id: customerId }, select: { status: true } });
      if (!customer) throw new NotFoundException('Customer not found');
      const previous = await tx.customerAuditEvent.findFirst({ where: { id, businessId, customerId, action: 'CRM_INTERACTION_RECORDED' } });
      if (previous) {
        const content = this.interactionContent(previous.afterState);
        if (content.kind !== kind || content.note !== note) throw new ConflictException('This activity request was already used.');
        return { id, createdAt: previous.createdAt, ...content };
      }
      if (customer.status !== CustomerStatus.ACTIVE) throw new ConflictException('Only active customers can receive new activities.');
      const event = await tx.customerAuditEvent.create({ data: {
        id, businessId, customerId, actorUserId, action: 'CRM_INTERACTION_RECORDED',
        reason: 'Customer interaction recorded', afterState: { kind, note },
      } });
      return { id, createdAt: event.createdAt, kind, note };
    });
  }

  // Standalone records and shared loyalty history are business-wide in this
  // workspace. Explicit grants at every location are required for staff.
  // Owner-only financial corrections remain separate from operational grants.
  async standaloneAccess(user: { userId: string; businessId: string; role: string }, db: Prisma.TransactionClient = this.prisma) {
    const denied = { canOperate: false, canRedeem: false };
    if (!user.userId || !user.businessId) return denied;
    if (user.role === 'OWNER') return { canOperate: true, canRedeem: true };
    const [activeUser, outlets, accesses, disabledBusiness, disabledOutlet] = await Promise.all([
      db.user.findFirst({ where: { id: user.userId, businessId: user.businessId, status: 'ACTIVE' }, select: { id: true } }),
      db.outlet.findMany({ where: { businessId: user.businessId }, select: { id: true } }),
      db.userOutletAccess.findMany({ where: { businessId: user.businessId, userId: user.userId, isActive: true, outlet: { businessId: user.businessId } }, select: { outletId: true, permissions: true } }),
      db.businessModuleSetting.findFirst({ where: { businessId: user.businessId, moduleKey: 'CUSTOMER_CRM', source: 'MANUAL', isEnabled: false }, select: { id: true } }),
      db.outletModuleSetting.findFirst({ where: { businessId: user.businessId, moduleKey: 'CUSTOMER_CRM', source: 'MANUAL', isEnabled: false }, select: { id: true } }),
    ]);
    if (!activeUser || !outlets.length || disabledBusiness || disabledOutlet) return denied;
    const operationGrants = accesses.filter(a => a.permissions.includes('crm.standalone.operate') && ['crm.view', 'crm.lookup', 'crm.customer.edit', 'crm.loyalty.view'].every(p => hasPermission(a.permissions, p)));
    const canOperate = outlets.every(o => operationGrants.some(a => a.outletId === o.id));
    const canRedeem = canOperate && outlets.every(o => operationGrants.some(a => a.outletId === o.id && a.permissions.includes('crm.standalone.redeem')));
    return { canOperate, canRedeem };
  }

  private async assertStandaloneOperator(user: { userId: string; businessId: string; role: string }, db: Prisma.TransactionClient, redeem = false) {
    const access = await this.standaloneAccess(user, db);
    if (!(redeem ? access.canRedeem : access.canOperate)) {
      throw new ForbiddenException('Explicit standalone CRM permission is required at every business location.');
    }
  }

  // A recorded external purchase is not a tax invoice or proof of payment.
  private assertStandaloneOwner(user: { userId: string; businessId: string; role: string }) {
    if (!user.userId || !user.businessId || user.role !== 'OWNER') {
      throw new ForbiddenException('Only the business owner can manage standalone customer records.');
    }
  }

  async listStandaloneActivities(user: { userId: string; businessId: string; role: string }, customerId: string) {
    await this.assertStandaloneOperator(user, this.prisma);
    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, businessId: user.businessId }, select: { id: true } });
    if (!customer) throw new NotFoundException('Customer not found');
    const [entries, outlets, program] = await Promise.all([
      this.prisma.crmStandaloneActivity.findMany({ where: { businessId: user.businessId, customerId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
      this.prisma.outlet.findMany({ where: { businessId: user.businessId, status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.customerLoyaltyProgram.findUnique({ where: { businessId: user.businessId }, select: { isActive: true } }),
    ]);
    const points = await this.standalonePointHistory(this.prisma, user.businessId, entries.map((entry) => entry.id));
    return { entries: entries.map((entry) => ({ ...this.serializeStandaloneActivity(entry), ...(points.get(entry.id) ?? { pointsEarned: 0, pointsReversed: 0, redemption: null }) })), outlets, pointsEnabled: program?.isActive === true };
  }

  // Paid membership records have business-wide scope, not outlet attribution.
  // Non-owner staff must receive an explicit operational grant in every outlet.
  // No default role template or wildcard alone confers this new permission.
  async membershipAccess(user: { userId: string; businessId: string; role: string }) {
    if (!user.userId || !user.businessId) return { canOperate: false };
    if (user.role === 'OWNER') return { canOperate: true };
    const [outlets, accesses] = await Promise.all([
      this.prisma.outlet.findMany({ where: { businessId: user.businessId }, select: { id: true } }),
      this.prisma.userOutletAccess.findMany({ where: { businessId: user.businessId, userId: user.userId, isActive: true, outlet: { businessId: user.businessId } }, select: { outletId: true, permissions: true } }),
    ]);
    const allowed = new Set(accesses.filter(a => a.permissions.includes('crm.membership.operate') && ['crm.view', 'crm.lookup', 'crm.customer.edit'].every(p => hasPermission(a.permissions, p))).map(a => a.outletId));
    return { canOperate: outlets.length > 0 && outlets.every(o => allowed.has(o.id)) };
  }

  private async assertMembershipOperator(user: { userId: string; businessId: string; role: string }) {
    if (!(await this.membershipAccess(user)).canOperate) throw new ForbiddenException('Membership operations require explicit authorization for every business location.');
  }

  // Paid customer plans are independent of platform subscriptions, POS and tax invoices.
  async membershipPlans(user: { userId: string; businessId: string; role: string }) {
    await this.assertMembershipOperator(user);
    return this.prisma.crmMembershipPlan.findMany({ where: { businessId: user.businessId }, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  }

  async createMembershipPlan(user: { userId: string; businessId: string; role: string }, body: unknown) {
    this.assertStandaloneOwner(user);
    const input = this.membershipInput(body, ['name', 'price', 'durationDays', 'includedUses']);
    const name = this.membershipText(input.name, 80);
    const price = this.membershipAmount(input.price);
    const durationDays = input.durationDays;
    const includedUses = input.includedUses == null ? null : input.includedUses;
    if (includedUses !== null && (typeof includedUses !== 'number' || !Number.isInteger(includedUses) || includedUses < 1 || includedUses > 10000)) throw new BadRequestException('Included uses must be 1–10000, or leave blank.');
    if (typeof durationDays !== 'number' || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3660) throw new BadRequestException('Duration must be 1–3660 days.');
    const { businessId, userId } = user;
    const nameKey = name.toLowerCase();
    return this.prisma.$transaction(async tx => {
      await this.acquireLocks(tx, [`crm:membership:plan-name:${businessId}:${nameKey}`]);
      const existing = await tx.crmMembershipPlan.findFirst({ where: { businessId, nameKey } });
      if (existing) {
        if (existing.name === name && existing.price.eq(price) && existing.durationDays === durationDays && existing.includedUses === includedUses && existing.active) return existing;
        throw new ConflictException('A plan with this name already exists. Choose a new name.');
      }
      return tx.crmMembershipPlan.create({ data: { businessId, name, nameKey, price, durationDays, includedUses, createdByUserId: userId } });
    });
  }

  async retireMembershipPlan(user: { userId: string; businessId: string; role: string }, planId: string) {
    this.assertStandaloneOwner(user);
    const { businessId, userId } = user;
    return this.prisma.$transaction(async tx => {
      await this.acquireLocks(tx, [`crm:membership:plan:${businessId}:${planId}`]);
      const plan = await tx.crmMembershipPlan.findFirst({ where: { id: planId, businessId } });
      if (!plan) throw new NotFoundException('Plan not found.');
      if (!plan.active) return plan;
      return tx.crmMembershipPlan.update({ where: { id: plan.id }, data: { active: false, retiredAt: new Date(), retiredByUserId: userId } });
    });
  }

  private membershipInput(body: unknown, allowed: string[]) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !allowed.includes(k))) throw new BadRequestException('Invalid membership details.');
    return body as Record<string, unknown>;
  }

  private membershipText(value: unknown, max: number) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new BadRequestException('Complete the required details.');
    return value.trim();
  }

  private membershipAmount(value: unknown) {
    if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value)) throw new BadRequestException('Enter a valid NPR amount.');
    const amount = new Prisma.Decimal(value);
    if (amount.lte(0)) throw new BadRequestException('Payment must be positive.');
    return amount;
  }

  async customerMemberships(user: { userId: string; businessId: string; role: string }, customerId: string) {
    await this.assertMembershipOperator(user);
    const { businessId } = user;
    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, businessId }, select: { id: true, status: true } });
    if (!customer) throw new NotFoundException('Customer not found.');
    const entries = await this.prisma.crmMembershipPeriod.findMany({ where: { businessId, customerId }, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], take: 100,
      include: { _count: { select: { usages: { where: { voidedAt: null } } } }, usages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20, select: { id: true, createdAt: true, voidedAt: true, voidReason: true } } },
    });
    return entries.map(({ _count, ...entry }) => ({ ...entry, usedCount: _count.usages, remainingUses: entry.includedUses === null ? null : Math.max(0, entry.includedUses - _count.usages) }));
  }

  // Owner-only business-wide reporting. Financial sources are deliberately never added together.
  async operationalSummary(user: { userId: string; businessId: string; role: string }, daysRaw?: string) {
    this.assertStandaloneOwner(user);
    const requested = daysRaw === undefined ? '30' : daysRaw;
    if (!['7', '30', '90'].includes(requested)) throw new BadRequestException('Choose 7, 30 or 90 days.');
    const days = Number(requested);
    const businessId = user.businessId;
    return this.prisma.$transaction(async tx => {
      // Use the database transaction clock at the same precision as persisted timestamps.
      // Include equality: a record committed in the cutoff millisecond belongs in this snapshot.
      const [clock] = await tx.$queryRaw<Array<{ asOf: Date }>>`SELECT CURRENT_TIMESTAMP::timestamp(3) AS "asOf"`;
      const asOf = clock.asOf;
      const from = new Date(asOf.getTime() - days * 86400000);
      const range = { gte: from, lte: asOf };
      const activeCustomer: Prisma.CustomerWhereInput = { businessId, status: CustomerStatus.ACTIVE };
      const standalone: Prisma.CrmStandaloneActivityWhereInput = { businessId, voidedAt: null, createdAt: range };
      const activeMembership: Prisma.CrmMembershipPeriodWhereInput = { businessId, cancelledAt: null, startsAt: { lte: asOf }, endsAt: { gt: asOf } };
      const soon = new Date(asOf.getTime() + 7 * 86400000);
      const [activeCustomers, newCustomers, consentedCustomers, visits, purchases, invoices, membershipPayments, activeMemberships, expiringMemberships, pointsEarned, pointsRedeemed] = await Promise.all([
        tx.customer.count({ where: activeCustomer }),
        tx.customer.count({ where: { ...activeCustomer, createdAt: range } }),
        tx.customer.count({ where: { ...activeCustomer, marketingConsent: true } }),
        tx.crmStandaloneActivity.count({ where: { ...standalone, kind: 'VISIT' } }),
        tx.crmStandaloneActivity.aggregate({ where: { ...standalone, kind: 'PURCHASE' }, _count: { _all: true }, _sum: { amount: true } }),
        tx.taxInvoice.aggregate({ where: { businessId, status: TaxInvoiceStatus.FINALIZED, finalizedAt: range, order: { businessId, customerId: { not: null } } }, _count: { _all: true }, _sum: { grandTotal: true } }),
        tx.crmMembershipPeriod.aggregate({ where: { businessId, createdAt: range }, _count: { _all: true }, _sum: { amount: true } }),
        tx.crmMembershipPeriod.count({ where: activeMembership }),
        tx.crmMembershipPeriod.count({ where: { ...activeMembership, endsAt: { gt: asOf, lte: soon } } }),
        tx.customerLoyaltyTransaction.aggregate({ where: { businessId, type: LoyaltyTransactionType.EARN, createdAt: range }, _sum: { pointsDelta: true } }),
        tx.customerLoyaltyTransaction.aggregate({ where: { businessId, type: LoyaltyTransactionType.REDEEM, createdAt: range }, _sum: { pointsDelta: true } }),
      ]);
      return { asOf, from, days, activeCustomers, newCustomers, consentedCustomers, visits,
        externalPurchases: { count: purchases._count._all, amount: purchases._sum.amount?.toFixed(2) ?? '0.00' },
        posInvoices: { count: invoices._count._all, amount: invoices._sum.grandTotal?.toFixed(2) ?? '0.00' },
        membershipPayments: { count: membershipPayments._count._all, amount: membershipPayments._sum.amount?.toFixed(2) ?? '0.00' },
        activeMemberships, expiringMemberships, grossPointsEarned: pointsEarned._sum.pointsDelta ?? 0, grossPointsRedeemed: Math.abs(pointsRedeemed._sum.pointsDelta ?? 0) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async membershipSummary(user: { userId: string; businessId: string; role: string }) {
    await this.assertMembershipOperator(user);
    const businessId = user.businessId;
    const now = new Date();
    const soon = new Date(now.getTime() + 7 * 86400000);
    const active = { businessId, cancelledAt: null, startsAt: { lte: now }, endsAt: { gt: now } };
    const ending = { ...active, endsAt: { gt: now, lte: soon } };
    return this.prisma.$transaction(async tx => {
      const [activeCount, endingCount, scheduledCount, expiredPeriods, payments, upcoming] = await Promise.all([
        tx.crmMembershipPeriod.count({ where: active }),
        tx.crmMembershipPeriod.count({ where: ending }),
        tx.crmMembershipPeriod.count({ where: { businessId, cancelledAt: null, startsAt: { gt: now } } }),
        tx.crmMembershipPeriod.count({ where: { businessId, cancelledAt: null, endsAt: { lte: now } } }),
        tx.crmMembershipPeriod.aggregate({ where: { businessId }, _sum: { amount: true }, _count: { _all: true } }),
        tx.crmMembershipPeriod.findMany({ where: ending, orderBy: [{ endsAt: 'asc' }, { id: 'asc' }], take: 50, select: { id: true, customerId: true, planName: true, endsAt: true, customer: { select: { displayName: true, crmMembershipPeriods: { where: { businessId, cancelledAt: null, startsAt: { gt: now } }, select: { id: true }, take: 1 } } } } }),
      ]);
      return { asOf: now, activeCount, endingCount, scheduledCount, expiredPeriods, paymentCount: payments._count._all, recordedPayments: payments._sum.amount?.toFixed(2) ?? '0.00', upcoming: upcoming.map(({ customer, ...p }) => ({ ...p, customerName: customer.displayName, renewalScheduled: customer.crmMembershipPeriods.length > 0 })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async recordMembershipUsage(user: { userId: string; businessId: string; role: string }, customerId: string, periodId: string, body: unknown) {
    await this.assertMembershipOperator(user);
    const input = this.membershipInput(body, ['requestId']);
    const requestId = this.membershipText(input.requestId, 32);
    if (!/^[a-f0-9]{32}$/.test(requestId)) throw new BadRequestException('Invalid usage request.');
    const { businessId, userId } = user;
    return this.prisma.$transaction(async tx => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`]);
      const period = await tx.crmMembershipPeriod.findFirst({ where: { id: periodId, businessId, customerId } });
      if (!period) throw new NotFoundException('Membership period not found.');
      const existing = await tx.crmMembershipUsage.findFirst({ where: { periodId, requestId } });
      if (existing) return existing;
      const now = new Date();
      if (period.cancelledAt || period.startsAt > now || period.endsAt <= now || period.includedUses === null) throw new ConflictException('No active usage allowance for this period.');
      const customer = await tx.customer.findFirst({ where: { id: customerId, businessId, status: CustomerStatus.ACTIVE } });
      if (!customer) throw new ConflictException('Select an active customer.');
      const used = await tx.crmMembershipUsage.count({ where: { periodId, voidedAt: null } });
      if (used >= period.includedUses) throw new ConflictException('All included uses have been used.');
      return tx.crmMembershipUsage.create({ data: { periodId, requestId, actorUserId: userId, createdAt: now } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async voidMembershipUsage(user: { userId: string; businessId: string; role: string }, customerId: string, periodId: string, usageId: string, body: unknown) {
    this.assertStandaloneOwner(user);
    const reason = this.membershipText(this.membershipInput(body, ['reason']).reason, 500);
    const { businessId, userId } = user;
    return this.prisma.$transaction(async tx => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`]);
      const period = await tx.crmMembershipPeriod.findFirst({ where: { id: periodId, businessId, customerId } });
      if (!period) throw new NotFoundException('Membership period not found.');
      const usage = await tx.crmMembershipUsage.findFirst({ where: { id: usageId, periodId } });
      if (!usage) throw new NotFoundException('Usage record not found.');
      if (usage.voidedAt) {
        if (usage.voidReason !== reason) throw new ConflictException('Usage already corrected with a different reason.');
        return usage;
      }
      return tx.crmMembershipUsage.update({ where: { id: usageId }, data: { voidedAt: new Date(), voidedByUserId: userId, voidReason: reason } });
    });
  }

  async recordMembershipPayment(user: { userId: string; businessId: string; role: string }, customerId: string, body: unknown) {
    await this.assertMembershipOperator(user);
    const input = this.membershipInput(body, ['planId', 'amount', 'paymentMethod', 'receiptReference', 'requestId', 'confirmed']);
    const planId = this.membershipText(input.planId, 100);
    const amount = this.membershipAmount(input.amount);
    const receiptReference = this.membershipText(input.receiptReference, 100).toUpperCase();
    const requestId = this.membershipText(input.requestId, 32);
    const paymentMethod = input.paymentMethod;
    if (!/^[a-f0-9]{32}$/.test(requestId) || input.confirmed !== true || (paymentMethod !== 'CASH' && paymentMethod !== 'BANK' && paymentMethod !== 'QR')) throw new BadRequestException('Confirm payment received and select payment method.');
    const { businessId, userId } = user;
    return this.prisma.$transaction(async tx => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`, `crm:membership:plan:${businessId}:${planId}`, `crm:membership:request:${businessId}:${requestId}`, `crm:membership:receipt:${businessId}:${receiptReference}`]);
      const customer = await tx.customer.findFirst({ where: { id: customerId, businessId } });
      if (!customer) throw new NotFoundException('Customer not found.');
      const existing = await tx.crmMembershipPeriod.findFirst({ where: { businessId, requestId } });
      if (existing) {
        if (existing.originalCustomerId !== customerId || existing.planId !== planId || !existing.amount.eq(amount) || existing.paymentMethod !== paymentMethod || existing.receiptReference !== receiptReference) throw new ConflictException('Request already used for another payment.');
        return existing;
      }
      if (customer.status !== CustomerStatus.ACTIVE) throw new ConflictException('Select an active customer.');
      const plan = await tx.crmMembershipPlan.findFirst({ where: { id: planId, businessId, active: true } });
      if (!plan) throw new ConflictException('Select an active plan.');
      if (!plan.price.eq(amount)) throw new ConflictException('Plan price changed. Refresh before recording payment.');
      if (await tx.crmMembershipPeriod.findFirst({ where: { businessId, receiptReference } })) throw new ConflictException('Membership receipt reference already recorded.');
      const now = new Date();
      const current = await tx.crmMembershipPeriod.findFirst({ where: { businessId, customerId, cancelledAt: null, endsAt: { gt: now } }, orderBy: { endsAt: 'desc' } });
      if (current && (current.planId !== planId || current.startsAt > now)) throw new ConflictException('This customer already has another active or scheduled membership.');
      const startsAt = current ? current.endsAt : now;
      const endsAt = new Date(startsAt.getTime() + plan.durationDays * 86400000);
      return tx.crmMembershipPeriod.create({ data: { businessId, customerId, originalCustomerId: customerId, planId, planName: plan.name, durationDays: plan.durationDays, includedUses: plan.includedUses, amount, paymentMethod, receiptReference, requestId, startsAt, endsAt, actorUserId: userId } });
    });
  }

  async cancelMembershipPeriod(user: { userId: string; businessId: string; role: string }, customerId: string, periodId: string, body: unknown) {
    this.assertStandaloneOwner(user);
    const input = this.membershipInput(body, ['reason']);
    const reason = this.membershipText(input.reason, 500);
    const { businessId, userId } = user;
    return this.prisma.$transaction(async tx => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`]);
      const period = await tx.crmMembershipPeriod.findFirst({ where: { id: periodId, businessId, customerId } });
      if (!period) throw new NotFoundException('Membership period not found.');
      if (period.cancelledAt) {
        if (period.cancellationReason !== reason) throw new ConflictException('Membership already cancelled with a different reason.');
        return period;
      }
      const now = new Date();
      if (period.endsAt <= now) throw new ConflictException('Expired periods cannot be cancelled.');
      if (await tx.crmMembershipPeriod.findFirst({ where: { businessId, customerId, cancelledAt: null, startsAt: { gte: period.endsAt } } })) throw new ConflictException('Cancel the scheduled renewal first.');
      return tx.crmMembershipPeriod.update({ where: { id: period.id }, data: { cancelledAt: now, cancelledByUserId: userId, cancellationReason: reason } });
    });
  }

  private serializeStandaloneActivity<T extends { amount: Prisma.Decimal | null }>(entry: T) {
    return { ...entry, amount: entry.amount?.toFixed(2) ?? null };
  }

  private async standalonePointHistory(tx: Prisma.TransactionClient, businessId: string, ids: string[]) {
    type Redemption = { points: number; value: string; createdAt: Date; reversedAt: Date | null; reversalReason: string | null };
    const result = new Map<string, { pointsEarned: number; pointsReversed: number; redemption: Redemption | null }>();
    if (!ids.length) return result;
    const ledger = await tx.customerLoyaltyTransaction.findMany({ where: { businessId, sourceType: LoyaltySourceType.CRM_STANDALONE, sourceId: { in: ids } }, select: { sourceId: true, type: true, pointsDelta: true, referenceKey: true, moneyAmount: true, createdAt: true, reason: true } });
    for (const row of ledger) {
      if (!row.sourceId) continue;
      const value = result.get(row.sourceId) ?? { pointsEarned: 0, pointsReversed: 0, redemption: null };
      if (row.referenceKey === `standalone-earn:${row.sourceId}` && row.type === LoyaltyTransactionType.EARN) value.pointsEarned += row.pointsDelta;
      if (row.referenceKey === `standalone-reversal:${row.sourceId}` && row.type === LoyaltyTransactionType.REVERSAL) value.pointsReversed -= row.pointsDelta;
      if (row.referenceKey === `standalone-redeem:${row.sourceId}` && row.type === LoyaltyTransactionType.REDEEM) value.redemption = { points: -row.pointsDelta, value: row.moneyAmount?.toFixed(2) ?? '0.00', createdAt: row.createdAt, reversedAt: null, reversalReason: null };
      result.set(row.sourceId, value);
    }
    for (const row of ledger) {
      if (!row.sourceId || row.referenceKey !== `standalone-redeem-reversal:${row.sourceId}` || row.type !== LoyaltyTransactionType.REVERSAL) continue;
      const redemption = result.get(row.sourceId)?.redemption;
      if (redemption) { redemption.reversedAt = row.createdAt; redemption.reversalReason = row.reason; }
    }
    return result;
  }

  private async standaloneRecordWithPoints<T extends { id: string; businessId: string; amount: Prisma.Decimal | null }>(tx: Prisma.TransactionClient, entry: T) {
    const history = await this.standalonePointHistory(tx, entry.businessId, [entry.id]);
    return { ...this.serializeStandaloneActivity(entry), ...(history.get(entry.id) ?? { pointsEarned: 0, pointsReversed: 0, redemption: null }) };
  }

  async recordStandaloneActivity(user: { userId: string; businessId: string; role: string }, customerId: string, body: unknown) {
    await this.assertStandaloneOperator(user, this.prisma);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid record.');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => !['kind', 'amount', 'sourceReference', 'outletId', 'note', 'requestId', 'loyaltyRequested'].includes(key))) throw new BadRequestException('Unexpected record field.');
    const { kind, requestId } = input;
    if (input.loyaltyRequested !== undefined && typeof input.loyaltyRequested !== 'boolean') throw new BadRequestException('Invalid points selection.');
    const loyaltyRequested = input.loyaltyRequested === true;
    if (loyaltyRequested && kind !== 'PURCHASE') throw new BadRequestException('Only external purchases can earn base points.');
    const note = typeof input.note === 'string' ? input.note.trim() : null;
    const outletId = typeof input.outletId === 'string' ? input.outletId.trim() : null;
    if ((kind !== 'VISIT' && kind !== 'PURCHASE') || typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId) || note === null || note.length > 500 || (input.outletId !== null && (!outletId || outletId.length > 100))) throw new BadRequestException('Invalid activity details.');
    const sourceReference = typeof input.sourceReference === 'string' ? input.sourceReference.trim().toUpperCase() : null;
    let amount: Prisma.Decimal | null = null;
    if (kind === 'PURCHASE') {
      if (!sourceReference || sourceReference.length > 100 || typeof input.amount !== 'string' || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(input.amount)) throw new BadRequestException('Enter a purchase amount and unique receipt reference.');
      amount = new Prisma.Decimal(input.amount);
      if (amount.lte(0)) throw new BadRequestException('Purchase amount must be positive.');
    } else if (input.amount !== null || input.sourceReference !== null) throw new BadRequestException('Visits do not have a purchase amount or receipt reference.');
    const reference = kind === 'PURCHASE' ? sourceReference : null;
    const { businessId, userId } = user;
    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`, `crm:standalone:request:${businessId}:${requestId}`, ...(reference ? [`crm:standalone:receipt:${businessId}:${reference}`] : [])]);
      await this.assertStandaloneOperator(user, tx);
      const customer = await tx.customer.findFirst({ where: { id: customerId, businessId }, select: { status: true } });
      if (!customer) throw new NotFoundException('Customer not found');
      const existing = await tx.crmStandaloneActivity.findFirst({ where: { businessId, requestId } });
      if (existing) {
        if (existing.originalCustomerId !== customerId || existing.loyaltyRequested !== loyaltyRequested || existing.kind !== kind || existing.sourceReference !== reference || existing.outletId !== outletId || existing.note !== (note || null) || (existing.amount?.toFixed(2) ?? null) !== (amount?.toFixed(2) ?? null)) throw new ConflictException('Request already used for another record.');
        return this.standaloneRecordWithPoints(tx, existing);
      }
      if (customer.status !== CustomerStatus.ACTIVE) throw new ConflictException('Select an active customer.');
      if (outletId) {
        const outlet = await tx.outlet.findFirst({ where: { id: outletId, businessId, status: 'ACTIVE' }, select: { id: true } });
        if (!outlet) throw new ForbiddenException('Select an active outlet belonging to this business.');
      } else if (await tx.outlet.count({ where: { businessId } })) throw new BadRequestException('Select a location for this record.');
      if (reference && await tx.crmStandaloneActivity.findFirst({ where: { businessId, sourceReference: reference }, select: { id: true } })) throw new ConflictException('This receipt reference is already recorded.');
      const entry = await tx.crmStandaloneActivity.create({ data: { businessId, customerId, originalCustomerId: customerId, loyaltyRequested, outletId, kind, amount, currency: 'NPR', sourceReference: reference, note: note || null, requestId, actorUserId: userId } });
      await this.customerLoyaltyService.awardStandalonePurchaseInTransaction(tx, entry);
      return this.standaloneRecordWithPoints(tx, entry);
    });
  }

  async redeemStandaloneActivity(user: { userId: string; businessId: string; role: string }, customerId: string, activityId: string, body: unknown, reverse = false) {
    if (reverse) this.assertStandaloneOwner(user);
    else await this.assertStandaloneOperator(user, this.prisma, true);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid redemption.');
    const input = body as Record<string, unknown>;
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    const points = input.points;
    if (Object.keys(input).some((key) => !(reverse ? ['reason', 'confirmed'] : ['points', 'confirmed', 'expectedValue']).includes(key)) || input.confirmed !== true || (reverse ? !reason || reason.length > 500 : typeof input.expectedValue !== 'string' || !/^(?:0|[1-9]\d{0,13})\.\d{2}$/.test(input.expectedValue) || typeof points !== 'number' || !Number.isSafeInteger(points) || points < 1 || points > 2147483647 || input.confirmed !== true)) throw new BadRequestException(reverse ? 'Enter a reversal reason.' : 'Enter points and confirm the external benefit.');
    const { businessId, userId } = user;
    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`, `crm:standalone:void:${businessId}:${activityId}`]);
      if (!reverse) await this.assertStandaloneOperator(user, tx, true);
      const entry = await tx.crmStandaloneActivity.findFirst({ where: { id: activityId, businessId, customerId } });
      if (!entry) throw new NotFoundException('Record not found.');
      if (entry.kind !== 'PURCHASE' || entry.voidedAt) throw new ConflictException('Select a non-voided purchase.');
      const customer = await tx.customer.findFirst({ where: { id: customerId, businessId, status: CustomerStatus.ACTIVE }, select: { id: true } });
      if (!customer) throw new ConflictException('Select an active customer.');
      if (reverse) await this.customerLoyaltyService.reverseStandaloneRedemptionInTransaction(tx, entry, userId, reason);
      else await this.customerLoyaltyService.redeemStandalonePurchaseInTransaction(tx, entry, userId, points as number, new Prisma.Decimal(input.expectedValue as string));
      return this.standaloneRecordWithPoints(tx, entry);
    });
  }

  async voidStandaloneActivity(user: { userId: string; businessId: string; role: string }, customerId: string, activityId: string, body: unknown) {
    this.assertStandaloneOwner(user);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Reason required.');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => !['reason', 'outletId'].includes(key))) throw new BadRequestException('Unexpected correction field.');
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (!reason || reason.length > 500) throw new BadRequestException('Enter a correction reason.');
    const { businessId, userId } = user;
    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [`customer:lifecycle:${businessId}:${customerId}`, `crm:standalone:void:${businessId}:${activityId}`]);
      const entry = await tx.crmStandaloneActivity.findFirst({ where: { id: activityId, businessId, customerId } });
      if (!entry) throw new NotFoundException('Record not found.');
      if (input.outletId !== entry.outletId) throw new BadRequestException('Record location does not match.');
      if (entry.voidedAt) {
        if (entry.voidReason !== reason) throw new ConflictException('Record already voided.');
        return this.standaloneRecordWithPoints(tx, entry);
      }
      const history = await this.standalonePointHistory(tx, businessId, [entry.id]);
      const redemption = history.get(entry.id)?.redemption;
      if (redemption && !redemption.reversedAt) throw new ConflictException('Reverse the purchase redemption before voiding the purchase.');
      await this.customerLoyaltyService.reverseStandalonePurchaseInTransaction(tx, entry, userId, reason);
      const updated = await tx.crmStandaloneActivity.update({ where: { id: entry.id }, data: { voidedAt: new Date(), voidedByUserId: userId, voidReason: reason } });
      return this.standaloneRecordWithPoints(tx, updated);
    });
  }

  async audit(
    businessId: string,
    customerId: string,
  ) {
    const exists = await this.prisma.customer.findFirst({
      where: {
        id: customerId,
        businessId,
      },
      select: { id: true },
    });

    if (!exists) {
      throw new NotFoundException('Customer not found');
    }

    const events = await this.prisma.customerAuditEvent.findMany({
      where: {
        businessId,
        customerId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 200,
    });
    return events.map((event) => event.action === 'CRM_INTERACTION_RECORDED'
      ? { ...event, afterState: null, beforeState: null, metadata: null }
      : event);
  }

  async create(
    businessId: string,
    actorUserId: string,
    dto: CreateCustomerDto,
  ) {
    const displayName = this.cleanText(dto.displayName);

    if (!displayName) {
      throw new BadRequestException(
        'Customer name is required.',
      );
    }

    const normalizedPhone = this.normalizePhone(dto.phone);
    const normalizedEmail = this.normalizeEmail(dto.email);
    const now = new Date();

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireLocks(tx, [
          `customer:sequence:${businessId}`,
          ...this.identityLockKeys(
            businessId,
            normalizedPhone,
            normalizedEmail,
          ),
        ]);

        await this.assertIdentityAvailable(
          tx,
          businessId,
          normalizedPhone,
          normalizedEmail,
        );

        const lastCustomer = await tx.customer.findFirst({
          where: { businessId },
          orderBy: { customerNumber: 'desc' },
          select: { customerNumber: true },
        });

        const customer = await tx.customer.create({
          data: {
            businessId,
            customerNumber:
              (lastCustomer?.customerNumber ?? 0) + 1,
            displayName,
            normalizedName:
              this.normalizeName(displayName),
            phone: dto.phone
              ? this.cleanText(dto.phone)
              : null,
            normalizedPhone,
            email: dto.email
              ? this.cleanText(dto.email)
              : null,
            normalizedEmail,
            panOrVat: dto.panOrVat
              ? this.cleanText(dto.panOrVat).toUpperCase()
              : null,
            address: dto.address
              ? this.cleanText(dto.address)
              : null,
            dateOfBirth: dto.dateOfBirth
              ? new Date(dto.dateOfBirth)
              : null,
            anniversary: dto.anniversary
              ? new Date(dto.anniversary)
              : null,
            preferences: dto.preferences
              ? (dto.preferences as Prisma.InputJsonValue)
              : undefined,
            tags: this.normalizeTags(dto.tags),
            notes: dto.notes
              ? this.cleanText(dto.notes)
              : null,
            marketingConsent:
              dto.marketingConsent ?? false,
            marketingConsentAt:
              dto.marketingConsent ? now : null,
            createdByUserId: actorUserId,
            updatedByUserId: actorUserId,
          },
        });

        await this.createAudit(tx, {
          businessId,
          customerId: customer.id,
          actorUserId,
          action: 'CUSTOMER_CREATED',
          afterState: customer,
        });

        return this.serializeCustomer(customer);
      },
    );
  }

  async update(
    businessId: string,
    actorUserId: string,
    customerId: string,
    dto: UpdateCustomerDto,
  ) {
    const requestedPhone =
      dto.phone !== undefined
        ? this.normalizePhone(dto.phone)
        : null;
    const requestedEmail =
      dto.email !== undefined
        ? this.normalizeEmail(dto.email)
        : null;

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireLocks(tx, [
          `customer:lifecycle:${businessId}:${customerId}`,
          ...(dto.phone !== undefined ||
          dto.email !== undefined
            ? this.identityLockKeys(
                businessId,
                requestedPhone,
                requestedEmail,
              )
            : []),
        ]);

        const customer = await tx.customer.findFirst({
          where: {
            id: customerId,
            businessId,
          },
        });

        if (!customer) {
          throw new NotFoundException(
            'Customer not found',
          );
        }

        if (customer.status === CustomerStatus.MERGED) {
          throw new ConflictException({
            code: 'CUSTOMER_MERGED_IDENTITY_LOCKED',
            mergedIntoCustomerId:
              customer.mergedIntoCustomerId,
            message:
              'This customer identity has already been merged and cannot be edited.',
          });
        }

        const nextPhone =
          dto.phone !== undefined
            ? requestedPhone
            : customer.normalizedPhone;
        const nextEmail =
          dto.email !== undefined
            ? requestedEmail
            : customer.normalizedEmail;

        await this.assertIdentityAvailable(
          tx,
          businessId,
          nextPhone,
          nextEmail,
          customerId,
        );

        const nextDisplayName =
          dto.displayName !== undefined
            ? this.cleanText(dto.displayName)
            : customer.displayName;

        if (!nextDisplayName) {
          throw new BadRequestException(
            'Customer name is required.',
          );
        }

        const nextConsent =
          dto.marketingConsent ??
          customer.marketingConsent;

        const updated = await tx.customer.update({
          where: { id: customerId },
          data: {
            ...(dto.displayName !== undefined
              ? {
                  displayName: nextDisplayName,
                  normalizedName:
                    this.normalizeName(nextDisplayName),
                }
              : {}),
            ...(dto.phone !== undefined
              ? {
                  phone: dto.phone
                    ? this.cleanText(dto.phone)
                    : null,
                  normalizedPhone: requestedPhone,
                }
              : {}),
            ...(dto.email !== undefined
              ? {
                  email: dto.email
                    ? this.cleanText(dto.email)
                    : null,
                  normalizedEmail: requestedEmail,
                }
              : {}),
            ...(dto.panOrVat !== undefined
              ? {
                  panOrVat: dto.panOrVat
                    ? this.cleanText(
                        dto.panOrVat,
                      ).toUpperCase()
                    : null,
                }
              : {}),
            ...(dto.address !== undefined
              ? {
                  address: dto.address
                    ? this.cleanText(dto.address)
                    : null,
                }
              : {}),
            ...(dto.dateOfBirth !== undefined
              ? {
                  dateOfBirth: dto.dateOfBirth
                    ? new Date(dto.dateOfBirth)
                    : null,
                }
              : {}),
            ...(dto.anniversary !== undefined
              ? {
                  anniversary: dto.anniversary
                    ? new Date(dto.anniversary)
                    : null,
                }
              : {}),
            ...(dto.preferences !== undefined
              ? {
                  preferences:
                    dto.preferences === null
                      ? Prisma.JsonNull
                      : (dto.preferences as Prisma.InputJsonValue),
                }
              : {}),
            ...(dto.tags !== undefined
              ? {
                  tags: this.normalizeTags(dto.tags),
                }
              : {}),
            ...(dto.notes !== undefined
              ? {
                  notes: dto.notes
                    ? this.cleanText(dto.notes)
                    : null,
                }
              : {}),
            ...(dto.marketingConsent !== undefined
              ? {
                  marketingConsent: nextConsent,
                  marketingConsentAt:
                    nextConsent
                      ? customer.marketingConsentAt ??
                        new Date()
                      : null,
                }
              : {}),
            updatedByUserId: actorUserId,
          },
        });

        await this.createAudit(tx, {
          businessId,
          customerId,
          actorUserId,
          action: 'CUSTOMER_UPDATED',
          beforeState: customer,
          afterState: updated,
        });

        return this.serializeCustomer(updated);
      },
    );
  }

  async archive(
    businessId: string,
    actorUserId: string,
    customerId: string,
    reason?: string,
  ) {
    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireLocks(tx, [
          `customer:lifecycle:${businessId}:${customerId}`,
        ]);

        const customer = await tx.customer.findFirst({
          where: {
            id: customerId,
            businessId,
          },
        });

        if (!customer) {
          throw new NotFoundException(
            'Customer not found',
          );
        }

        if (customer.status === CustomerStatus.MERGED) {
          throw new ConflictException(
            'Merged customer identities cannot be archived.',
          );
        }

        if (await tx.crmMembershipPeriod.findFirst({ where: { businessId, customerId, cancelledAt: null, endsAt: { gt: new Date() } } })) {
          throw new ConflictException('Cancel or wait for active and scheduled memberships before archiving this customer.');
        }

        await this.customerLoyaltyService
          .assertCustomerLifecycleCanArchiveInTransaction(
            tx,
            businessId,
            customerId,
          );

        if (customer.status === CustomerStatus.ARCHIVED) {
          return this.serializeCustomer(customer);
        }

        const updated = await tx.customer.update({
          where: { id: customerId },
          data: {
            status: CustomerStatus.ARCHIVED,
            archivedAt: new Date(),
            archivedByUserId: actorUserId,
            archiveReason:
              this.cleanText(reason) || null,
            updatedByUserId: actorUserId,
          },
        });

        await this.createAudit(tx, {
          businessId,
          customerId,
          actorUserId,
          action: 'CUSTOMER_ARCHIVED',
          reason: this.cleanText(reason) || null,
          beforeState: customer,
          afterState: updated,
        });

        return this.serializeCustomer(updated);
      },
    );
  }

  async restore(
    businessId: string,
    actorUserId: string,
    customerId: string,
    reason?: string,
  ) {
    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireLocks(tx, [
          `customer:lifecycle:${businessId}:${customerId}`,
        ]);

        const customer = await tx.customer.findFirst({
          where: {
            id: customerId,
            businessId,
          },
        });

        if (!customer) {
          throw new NotFoundException(
            'Customer not found',
          );
        }

        if (customer.status === CustomerStatus.MERGED) {
          throw new ConflictException({
            code: 'CUSTOMER_MERGED_IDENTITY_LOCKED',
            mergedIntoCustomerId:
              customer.mergedIntoCustomerId,
            message:
              'Merged customer identities cannot be restored.',
          });
        }

        if (customer.status === CustomerStatus.ACTIVE) {
          return this.serializeCustomer(customer);
        }

        await this.assertIdentityAvailable(
          tx,
          businessId,
          customer.normalizedPhone,
          customer.normalizedEmail,
          customerId,
        );

        const updated = await tx.customer.update({
          where: { id: customerId },
          data: {
            status: CustomerStatus.ACTIVE,
            archivedAt: null,
            archivedByUserId: null,
            archiveReason: null,
            updatedByUserId: actorUserId,
          },
        });

        await this.createAudit(tx, {
          businessId,
          customerId,
          actorUserId,
          action: 'CUSTOMER_RESTORED',
          reason: this.cleanText(reason) || null,
          beforeState: customer,
          afterState: updated,
        });

        return this.serializeCustomer(updated);
      },
    );
  }

  async merge(
    businessId: string,
    actorUserId: string,
    dto: MergeCustomerDto,
  ) {
    const sourceCustomerId =
      this.cleanText(dto.sourceCustomerId);
    const targetCustomerId =
      this.cleanText(dto.targetCustomerId);
    const reason = this.cleanText(dto.reason);

    if (
      !sourceCustomerId ||
      !targetCustomerId ||
      sourceCustomerId === targetCustomerId
    ) {
      throw new BadRequestException(
        'Source and target customers must be different.',
      );
    }

    if (!reason) {
      throw new BadRequestException(
        'Merge reason is required.',
      );
    }

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireLocks(tx, [
          `customer:lifecycle:${businessId}:${sourceCustomerId}`,
          `customer:lifecycle:${businessId}:${targetCustomerId}`,
        ]);

        const [source, target] = await Promise.all([
          tx.customer.findFirst({
            where: {
              id: sourceCustomerId,
              businessId,
            },
          }),
          tx.customer.findFirst({
            where: {
              id: targetCustomerId,
              businessId,
            },
          }),
        ]);

        if (!source || !target) {
          throw new NotFoundException(
            'Source or target customer not found.',
          );
        }

        if (
          source.status === CustomerStatus.MERGED ||
          target.status === CustomerStatus.MERGED
        ) {
          throw new ConflictException(
            'A merged identity cannot be used as a merge source or target.',
          );
        }

        if (target.status !== CustomerStatus.ACTIVE) {
          throw new ConflictException(
            'Merge target must be an active customer.',
          );
        }

        const membershipNow = new Date();
        const [sourceMembership, targetMembership] = await Promise.all([sourceCustomerId, targetCustomerId].map(customerId => tx.crmMembershipPeriod.findFirst({ where: { businessId, customerId, cancelledAt: null, endsAt: { gt: membershipNow } } })));
        if (sourceMembership && targetMembership) throw new ConflictException('Both customers have an active or scheduled membership. Resolve the memberships before merging.');

        const loyaltyMerge =
          await this.customerLoyaltyService
            .mergeCustomerAccountsInTransaction(tx, {
              businessId,
              actorUserId,
              sourceCustomerId,
              targetCustomerId,
              reason,
            });

        const targetPhone =
          target.normalizedPhone ??
          source.normalizedPhone;
        const targetEmail =
          target.normalizedEmail ??
          source.normalizedEmail;

        await this.acquireLocks(tx, [
          ...this.identityLockKeys(
            businessId,
            targetPhone,
            targetEmail,
          ),
        ]);

        const sourceReleased = await tx.customer.update({
          where: { id: sourceCustomerId },
          data: {
            normalizedPhone: null,
            normalizedEmail: null,
            status: CustomerStatus.MERGED,
            mergedIntoCustomerId: targetCustomerId,
            archivedAt: new Date(),
            archivedByUserId: actorUserId,
            archiveReason: `Merged: ${reason}`,
            updatedByUserId: actorUserId,
          },
        });

        const updatedTarget = await tx.customer.update({
          where: { id: targetCustomerId },
          data: {
            ...(!target.phone && source.phone
              ? {
                  phone: source.phone,
                  normalizedPhone:
                    source.normalizedPhone,
                }
              : {}),
            ...(!target.email && source.email
              ? {
                  email: source.email,
                  normalizedEmail:
                    source.normalizedEmail,
                }
              : {}),
            ...(!target.panOrVat && source.panOrVat
              ? { panOrVat: source.panOrVat }
              : {}),
            ...(!target.address && source.address
              ? { address: source.address }
              : {}),
            tags: Array.from(
              new Set([
                ...target.tags,
                ...source.tags,
              ]),
            ),
            updatedByUserId: actorUserId,
          },
        });

        await tx.crmMembershipPeriod.updateMany({ where: { businessId, customerId: sourceCustomerId }, data: { customerId: targetCustomerId } });
        await tx.crmStandaloneActivity.updateMany({ where: { businessId, customerId: sourceCustomerId }, data: { customerId: targetCustomerId } });

        const [ordersMoved, reservationsMoved] =
          await Promise.all([
            tx.order.updateMany({
              where: {
                businessId,
                customerId: sourceCustomerId,
              },
              data: {
                customerId: targetCustomerId,
              },
            }),
            tx.tableReservation.updateMany({
              where: {
                businessId,
                customerId: sourceCustomerId,
              },
              data: {
                customerId: targetCustomerId,
              },
            }),
          ]);

        await this.createAudit(tx, {
          businessId,
          customerId: sourceCustomerId,
          actorUserId,
          action: 'CUSTOMER_MERGED_SOURCE',
          reason,
          beforeState: source,
          afterState: sourceReleased,
          metadata: {
            targetCustomerId,
            ordersMoved: ordersMoved.count,
            reservationsMoved:
              reservationsMoved.count,
            loyaltyMerge,
          },
        });

        await this.createAudit(tx, {
          businessId,
          customerId: targetCustomerId,
          actorUserId,
          action: 'CUSTOMER_MERGED_TARGET',
          reason,
          beforeState: target,
          afterState: updatedTarget,
          metadata: {
            sourceCustomerId,
            ordersMoved: ordersMoved.count,
            reservationsMoved:
              reservationsMoved.count,
            loyaltyMerge,
          },
        });

        return {
          sourceCustomer: this.serializeCustomer(
            sourceReleased,
          ),
          targetCustomer: this.serializeCustomer(
            updatedTarget,
          ),
          moved: {
            orders: ordersMoved.count,
            reservations:
              reservationsMoved.count,
          },
          loyaltyMerge,
        };
      },
    );
  }
}

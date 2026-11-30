import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerSegmentStatus,
  CustomerSegmentType,
  CustomerStatus,
  OrderStatus,
  Prisma,
  TaxInvoiceStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  CreateCustomerSegmentDto,
  CustomerSegmentConditionDto,
  CustomerSegmentField,
  CustomerSegmentLogic,
  CustomerSegmentOperator,
  CustomerSegmentRulesDto,
  UpdateCustomerSegmentDto,
} from '../dto/customer-segment.dto';

type CustomerFact = {
  id: string;
  displayName: string;
  phone: string | null;
  email: string | null;
  tags: string[];
  marketingConsent: boolean;
  dateOfBirth: Date | null;
  createdAt: Date;
  orderCount: number;
  finalizedInvoiceCount: number;
  lifetimeSpend: number;
  lastVisitAt: Date | null;
};

@Injectable()
export class CustomerSegmentsService {
  constructor(private readonly prisma: PrismaService) {}

  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }

  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
  }

  private serializeCustomer(customer: {
    id: string;
    customerNumber: number;
    displayName: string;
    phone: string | null;
    email: string | null;
    panOrVat: string | null;
    address: string | null;
    tags: string[];
    marketingConsent: boolean;
    status: CustomerStatus;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: customer.id,
      customerNumber: customer.customerNumber,
      customerCode: `CUS-${String(customer.customerNumber).padStart(6, '0')}`,
      displayName: customer.displayName,
      phone: customer.phone,
      email: customer.email,
      panOrVat: customer.panOrVat,
      address: customer.address,
      tags: customer.tags,
      marketingConsent: customer.marketingConsent,
      status: customer.status,
      createdAt: customer.createdAt.toISOString(),
      updatedAt: customer.updatedAt.toISOString(),
    };
  }

  private sanitizeRules(
    type: CustomerSegmentType,
    rules?: CustomerSegmentRulesDto | null,
  ) {
    if (type === CustomerSegmentType.MANUAL) {
      return null;
    }

    if (!rules) {
      throw new BadRequestException(
        'Dynamic segments require at least one governed rule.',
      );
    }

    if (!Array.isArray(rules.conditions) || rules.conditions.length < 1) {
      throw new BadRequestException(
        'Dynamic segments require at least one condition.',
      );
    }

    if (rules.conditions.length > 12) {
      throw new BadRequestException(
        'A segment may contain at most 12 conditions.',
      );
    }

    const conditions = rules.conditions.map((condition) =>
      this.validateCondition(condition),
    );

    return {
      logic:
        rules.logic === CustomerSegmentLogic.OR
          ? CustomerSegmentLogic.OR
          : CustomerSegmentLogic.AND,
      conditions,
    };
  }

  private validateCondition(condition: CustomerSegmentConditionDto) {
    const numericFields = new Set<CustomerSegmentField>([
      CustomerSegmentField.LIFETIME_SPEND,
      CustomerSegmentField.ORDER_COUNT,
      CustomerSegmentField.FINALIZED_INVOICE_COUNT,
      CustomerSegmentField.LAST_VISIT_DAYS,
      CustomerSegmentField.CREATED_DAYS,
      CustomerSegmentField.BIRTHDAY_MONTH,
    ]);

    const booleanFields = new Set<CustomerSegmentField>([
      CustomerSegmentField.MARKETING_CONSENT,
      CustomerSegmentField.HAS_PHONE,
      CustomerSegmentField.HAS_EMAIL,
    ]);

    const numericOperators = new Set<CustomerSegmentOperator>([
      CustomerSegmentOperator.EQ,
      CustomerSegmentOperator.NEQ,
      CustomerSegmentOperator.GT,
      CustomerSegmentOperator.GTE,
      CustomerSegmentOperator.LT,
      CustomerSegmentOperator.LTE,
    ]);

    if (numericFields.has(condition.field)) {
      if (!numericOperators.has(condition.operator)) {
        throw new BadRequestException(
          `${condition.field} does not support ${condition.operator}.`,
        );
      }

      const numericValue = Number(condition.value);
      if (!Number.isFinite(numericValue)) {
        throw new BadRequestException(
          `${condition.field} requires a numeric value.`,
        );
      }

      if (
        condition.field === CustomerSegmentField.BIRTHDAY_MONTH &&
        (numericValue < 1 || numericValue > 12)
      ) {
        throw new BadRequestException(
          'Birthday month must be between 1 and 12.',
        );
      }

      return {
        field: condition.field,
        operator: condition.operator,
        value: numericValue,
      };
    }

    if (booleanFields.has(condition.field)) {
      if (
        condition.operator !== CustomerSegmentOperator.EQ &&
        condition.operator !== CustomerSegmentOperator.NEQ
      ) {
        throw new BadRequestException(
          `${condition.field} supports only EQ or NEQ.`,
        );
      }

      const value =
        condition.value === true ||
        String(condition.value).toLowerCase() === 'true';

      return {
        field: condition.field,
        operator: condition.operator,
        value,
      };
    }

    if (condition.field === CustomerSegmentField.TAG) {
      if (
        condition.operator !== CustomerSegmentOperator.EQ &&
        condition.operator !== CustomerSegmentOperator.NEQ &&
        condition.operator !== CustomerSegmentOperator.CONTAINS &&
        condition.operator !== CustomerSegmentOperator.NOT_CONTAINS
      ) {
        throw new BadRequestException(
          'TAG supports EQ, NEQ, CONTAINS or NOT_CONTAINS.',
        );
      }

      const value = this.cleanText(condition.value);
      if (!value) {
        throw new BadRequestException('Tag value is required.');
      }

      return {
        field: condition.field,
        operator: condition.operator,
        value,
      };
    }

    throw new BadRequestException(
      `Unsupported segment field: ${condition.field}`,
    );
  }

  private async createAudit(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      segmentId: string;
      customerId?: string | null;
      actorUserId?: string | null;
      action: string;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.customerSegmentAuditEvent.create({
      data: {
        businessId: args.businessId,
        segmentId: args.segmentId,
        customerId: args.customerId || null,
        actorUserId: args.actorUserId || null,
        action: args.action,
        reason: args.reason || null,
        beforeState:
          args.beforeState === undefined
            ? undefined
            : this.json(args.beforeState),
        afterState:
          args.afterState === undefined
            ? undefined
            : this.json(args.afterState),
        metadata:
          args.metadata === undefined
            ? undefined
            : this.json(args.metadata),
      },
    });
  }

  private async requireSegment(
    businessId: string,
    segmentId: string,
  ) {
    const segment = await this.prisma.customerSegment.findFirst({
      where: { id: segmentId, businessId },
    });

    if (!segment) {
      throw new NotFoundException('Customer segment not found.');
    }

    return segment;
  }

  private async assertCustomerIds(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerIds: string[],
  ) {
    const uniqueIds = [...new Set(customerIds.filter(Boolean))];

    if (!uniqueIds.length) {
      return [];
    }

    const customers = await tx.customer.findMany({
      where: {
        businessId,
        id: { in: uniqueIds },
        status: CustomerStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (customers.length !== uniqueIds.length) {
      throw new BadRequestException(
        'One or more segment customers are missing, archived, merged, or belong to another business.',
      );
    }

    return uniqueIds;
  }

  async list(
    businessId: string,
    status: CustomerSegmentStatus = CustomerSegmentStatus.ACTIVE,
  ) {
    return this.prisma.customerSegment.findMany({
      where: { businessId, status },
      orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { members: true },
        },
      },
    });
  }

  async get(
    businessId: string,
    segmentId: string,
  ) {
    const segment = await this.prisma.customerSegment.findFirst({
      where: { id: segmentId, businessId },
      include: {
        members: {
          orderBy: { createdAt: 'asc' },
          include: {
            customer: {
              select: {
                id: true,
                customerNumber: true,
                displayName: true,
                phone: true,
                email: true,
                panOrVat: true,
                address: true,
                tags: true,
                marketingConsent: true,
                status: true,
                createdAt: true,
                updatedAt: true,
              },
            },
          },
        },
        _count: {
          select: { members: true },
        },
      },
    });

    if (!segment) {
      throw new NotFoundException('Customer segment not found.');
    }

    return {
      ...segment,
      members: segment.members.map((member) => ({
        id: member.id,
        customerId: member.customerId,
        createdAt: member.createdAt.toISOString(),
        customer: this.serializeCustomer(member.customer),
      })),
    };
  }

  async create(
    businessId: string,
    actorUserId: string,
    dto: CreateCustomerSegmentDto,
  ) {
    const name = this.cleanText(dto.name);

    if (!name) {
      throw new BadRequestException('Segment name is required.');
    }

    const rules = this.sanitizeRules(dto.type, dto.rules);

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.customerSegment.findFirst({
        where: {
          businessId,
          status: CustomerSegmentStatus.ACTIVE,
          name: {
            equals: name,
            mode: 'insensitive',
          },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictException({
          code: 'CUSTOMER_SEGMENT_NAME_EXISTS',
          message: 'An active customer segment with this name already exists.',
        });
      }

      const segment = await tx.customerSegment.create({
        data: {
          businessId,
          name,
          description: this.cleanText(dto.description) || null,
          type: dto.type,
          status: CustomerSegmentStatus.ACTIVE,
          rules: rules ? this.json(rules) : undefined,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      });

      let memberCount = 0;

      if (
        dto.type === CustomerSegmentType.MANUAL &&
        Array.isArray(dto.customerIds) &&
        dto.customerIds.length > 0
      ) {
        const customerIds = await this.assertCustomerIds(
          tx,
          businessId,
          dto.customerIds,
        );

        await tx.customerSegmentMember.createMany({
          data: customerIds.map((customerId) => ({
            businessId,
            segmentId: segment.id,
            customerId,
            addedByUserId: actorUserId,
          })),
          skipDuplicates: true,
        });

        memberCount = customerIds.length;
      }

      await this.createAudit(tx, {
        businessId,
        segmentId: segment.id,
        actorUserId,
        action: 'CUSTOMER_SEGMENT_CREATED',
        afterState: segment,
        metadata: {
          type: dto.type,
          initialMemberCount: memberCount,
        },
      });

      return {
        ...segment,
        _count: { members: memberCount },
      };
    });
  }

  async update(
    businessId: string,
    actorUserId: string,
    segmentId: string,
    dto: UpdateCustomerSegmentDto,
  ) {
    const current = await this.requireSegment(businessId, segmentId);

    if (current.status !== CustomerSegmentStatus.ACTIVE) {
      throw new ConflictException(
        'Archived customer segments must be restored before editing.',
      );
    }

    const name =
      dto.name === undefined
        ? current.name
        : this.cleanText(dto.name);

    if (!name) {
      throw new BadRequestException('Segment name is required.');
    }

    const rules =
      dto.rules === undefined
        ? undefined
        : this.sanitizeRules(current.type, dto.rules);

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.customerSegment.findFirst({
        where: {
          businessId,
          status: CustomerSegmentStatus.ACTIVE,
          id: { not: segmentId },
          name: {
            equals: name,
            mode: 'insensitive',
          },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictException({
          code: 'CUSTOMER_SEGMENT_NAME_EXISTS',
          message: 'An active customer segment with this name already exists.',
        });
      }

      const updated = await tx.customerSegment.update({
        where: { id: segmentId },
        data: {
          name,
          ...(dto.description !== undefined
            ? {
                description:
                  this.cleanText(dto.description) || null,
              }
            : {}),
          ...(rules !== undefined
            ? {
                rules: rules
                  ? this.json(rules)
                  : Prisma.DbNull,
              }
            : {}),
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        segmentId,
        actorUserId,
        action: 'CUSTOMER_SEGMENT_UPDATED',
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async replaceMembers(
    businessId: string,
    actorUserId: string,
    segmentId: string,
    customerIds: string[],
  ) {
    const current = await this.requireSegment(businessId, segmentId);

    if (current.status !== CustomerSegmentStatus.ACTIVE) {
      throw new ConflictException(
        'Archived customer segments cannot be modified.',
      );
    }

    if (current.type !== CustomerSegmentType.MANUAL) {
      throw new ConflictException(
        'Only MANUAL segments have directly managed members.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const normalizedIds = await this.assertCustomerIds(
        tx,
        businessId,
        customerIds,
      );

      const before = await tx.customerSegmentMember.findMany({
        where: { businessId, segmentId },
        select: { customerId: true },
      });

      await tx.customerSegmentMember.deleteMany({
        where: { businessId, segmentId },
      });

      if (normalizedIds.length) {
        await tx.customerSegmentMember.createMany({
          data: normalizedIds.map((customerId) => ({
            businessId,
            segmentId,
            customerId,
            addedByUserId: actorUserId,
          })),
          skipDuplicates: true,
        });
      }

      await this.createAudit(tx, {
        businessId,
        segmentId,
        actorUserId,
        action: 'CUSTOMER_SEGMENT_MEMBERS_REPLACED',
        beforeState: {
          customerIds: before.map((item) => item.customerId),
        },
        afterState: {
          customerIds: normalizedIds,
        },
        metadata: {
          previousCount: before.length,
          currentCount: normalizedIds.length,
        },
      });

      return {
        segmentId,
        memberCount: normalizedIds.length,
        customerIds: normalizedIds,
      };
    });
  }

  async archive(
    businessId: string,
    actorUserId: string,
    segmentId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);

    if (!cleanReason) {
      throw new BadRequestException('Archive reason is required.');
    }

    const current = await this.requireSegment(businessId, segmentId);

    if (current.status === CustomerSegmentStatus.ARCHIVED) {
      return current;
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.customerSegment.update({
        where: { id: segmentId },
        data: {
          status: CustomerSegmentStatus.ARCHIVED,
          archivedAt: new Date(),
          archivedByUserId: actorUserId,
          archiveReason: cleanReason,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        segmentId,
        actorUserId,
        action: 'CUSTOMER_SEGMENT_ARCHIVED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async restore(
    businessId: string,
    actorUserId: string,
    segmentId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);

    if (!cleanReason) {
      throw new BadRequestException('Restore reason is required.');
    }

    const current = await this.requireSegment(businessId, segmentId);

    if (current.status === CustomerSegmentStatus.ACTIVE) {
      return current;
    }

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.customerSegment.findFirst({
        where: {
          businessId,
          status: CustomerSegmentStatus.ACTIVE,
          id: { not: segmentId },
          name: {
            equals: current.name,
            mode: 'insensitive',
          },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictException({
          code: 'CUSTOMER_SEGMENT_NAME_EXISTS',
          message:
            'Restore is blocked because another active segment now uses this name.',
        });
      }

      const updated = await tx.customerSegment.update({
        where: { id: segmentId },
        data: {
          status: CustomerSegmentStatus.ACTIVE,
          archivedAt: null,
          archivedByUserId: null,
          archiveReason: null,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        segmentId,
        actorUserId,
        action: 'CUSTOMER_SEGMENT_RESTORED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async audit(
    businessId: string,
    segmentId: string,
  ) {
    await this.requireSegment(businessId, segmentId);

    return this.prisma.customerSegmentAuditEvent.findMany({
      where: { businessId, segmentId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  private compareNumber(
    actual: number,
    operator: CustomerSegmentOperator,
    expected: number,
  ) {
    if (operator === CustomerSegmentOperator.EQ) return actual === expected;
    if (operator === CustomerSegmentOperator.NEQ) return actual !== expected;
    if (operator === CustomerSegmentOperator.GT) return actual > expected;
    if (operator === CustomerSegmentOperator.GTE) return actual >= expected;
    if (operator === CustomerSegmentOperator.LT) return actual < expected;
    if (operator === CustomerSegmentOperator.LTE) return actual <= expected;
    return false;
  }

  private compareBoolean(
    actual: boolean,
    operator: CustomerSegmentOperator,
    expected: boolean,
  ) {
    if (operator === CustomerSegmentOperator.EQ) return actual === expected;
    if (operator === CustomerSegmentOperator.NEQ) return actual !== expected;
    return false;
  }

  private conditionMatches(
    fact: CustomerFact,
    condition: {
      field: CustomerSegmentField;
      operator: CustomerSegmentOperator;
      value?: string | number | boolean;
    },
  ) {
    const now = Date.now();

    switch (condition.field) {
      case CustomerSegmentField.LIFETIME_SPEND:
        return this.compareNumber(
          fact.lifetimeSpend,
          condition.operator,
          Number(condition.value),
        );
      case CustomerSegmentField.ORDER_COUNT:
        return this.compareNumber(
          fact.orderCount,
          condition.operator,
          Number(condition.value),
        );
      case CustomerSegmentField.FINALIZED_INVOICE_COUNT:
        return this.compareNumber(
          fact.finalizedInvoiceCount,
          condition.operator,
          Number(condition.value),
        );
      case CustomerSegmentField.LAST_VISIT_DAYS: {
        const days = fact.lastVisitAt
          ? Math.floor(
              (now - fact.lastVisitAt.getTime()) /
                (24 * 60 * 60 * 1000),
            )
          : 999999;
        return this.compareNumber(
          days,
          condition.operator,
          Number(condition.value),
        );
      }
      case CustomerSegmentField.CREATED_DAYS: {
        const days = Math.floor(
          (now - fact.createdAt.getTime()) /
            (24 * 60 * 60 * 1000),
        );
        return this.compareNumber(
          days,
          condition.operator,
          Number(condition.value),
        );
      }
      case CustomerSegmentField.BIRTHDAY_MONTH: {
        const month = fact.dateOfBirth
          ? fact.dateOfBirth.getUTCMonth() + 1
          : 0;
        return this.compareNumber(
          month,
          condition.operator,
          Number(condition.value),
        );
      }
      case CustomerSegmentField.MARKETING_CONSENT:
        return this.compareBoolean(
          fact.marketingConsent,
          condition.operator,
          Boolean(condition.value),
        );
      case CustomerSegmentField.HAS_PHONE:
        return this.compareBoolean(
          Boolean(fact.phone),
          condition.operator,
          Boolean(condition.value),
        );
      case CustomerSegmentField.HAS_EMAIL:
        return this.compareBoolean(
          Boolean(fact.email),
          condition.operator,
          Boolean(condition.value),
        );
      case CustomerSegmentField.TAG: {
        const expected = this.cleanText(condition.value).toLocaleLowerCase();
        const tags = fact.tags.map((tag) =>
          this.cleanText(tag).toLocaleLowerCase(),
        );
        const exact = tags.includes(expected);
        const contains = tags.some((tag) => tag.includes(expected));

        if (condition.operator === CustomerSegmentOperator.EQ) return exact;
        if (condition.operator === CustomerSegmentOperator.NEQ) return !exact;
        if (condition.operator === CustomerSegmentOperator.CONTAINS) {
          return contains;
        }
        if (condition.operator === CustomerSegmentOperator.NOT_CONTAINS) {
          return !contains;
        }
        return false;
      }
      default:
        return false;
    }
  }

  private async dynamicFacts(
    businessId: string,
  ) {
    const customers = await this.prisma.customer.findMany({
      where: {
        businessId,
        status: CustomerStatus.ACTIVE,
      },
      select: {
        id: true,
        customerNumber: true,
        displayName: true,
        phone: true,
        email: true,
        panOrVat: true,
        address: true,
        tags: true,
        marketingConsent: true,
        dateOfBirth: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { customerNumber: 'asc' },
    });

    const customerIds = customers.map((customer) => customer.id);

    if (!customerIds.length) {
      return {
        customers,
        facts: new Map<string, CustomerFact>(),
      };
    }

    const [orders, invoices] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['customerId'],
        where: {
          businessId,
          customerId: { in: customerIds },
          status: { not: OrderStatus.CANCELLED },
        },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      this.prisma.taxInvoice.findMany({
        where: {
          businessId,
          status: TaxInvoiceStatus.FINALIZED,
          order: {
            customerId: { in: customerIds },
          },
        },
        select: {
          grandTotal: true,
          order: {
            select: { customerId: true },
          },
        },
      }),
    ]);

    const orderMap = new Map<
      string,
      { count: number; lastVisitAt: Date | null }
    >();

    for (const row of orders) {
      if (!row.customerId) continue;

      orderMap.set(row.customerId, {
        count: row._count._all,
        lastVisitAt: row._max.createdAt || null,
      });
    }

    const invoiceMap = new Map<
      string,
      { count: number; spend: number }
    >();

    for (const invoice of invoices) {
      const customerId = invoice.order.customerId;
      if (!customerId) continue;

      const current = invoiceMap.get(customerId) || {
        count: 0,
        spend: 0,
      };

      current.count += 1;
      current.spend += Number(invoice.grandTotal || 0);

      invoiceMap.set(customerId, current);
    }

    const facts = new Map<string, CustomerFact>();

    for (const customer of customers) {
      const orderFact = orderMap.get(customer.id) || {
        count: 0,
        lastVisitAt: null,
      };
      const invoiceFact = invoiceMap.get(customer.id) || {
        count: 0,
        spend: 0,
      };

      facts.set(customer.id, {
        id: customer.id,
        displayName: customer.displayName,
        phone: customer.phone,
        email: customer.email,
        tags: customer.tags,
        marketingConsent: customer.marketingConsent,
        dateOfBirth: customer.dateOfBirth,
        createdAt: customer.createdAt,
        orderCount: orderFact.count,
        finalizedInvoiceCount: invoiceFact.count,
        lifetimeSpend: invoiceFact.spend,
        lastVisitAt: orderFact.lastVisitAt,
      });
    }

    return { customers, facts };
  }

  async customerMatchesAnyInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    segmentIds: string[],
    customerId: string,
  ) {
    const normalizedSegmentIds = [
      ...new Set(
        segmentIds
          .map((value) => this.cleanText(value))
          .filter(Boolean),
      ),
    ];

    if (normalizedSegmentIds.length === 0) {
      return true;
    }

    const segments = await tx.customerSegment.findMany({
      where: {
        businessId,
        id: { in: normalizedSegmentIds },
        status: CustomerSegmentStatus.ACTIVE,
      },
      select: {
        id: true,
        type: true,
        rules: true,
      },
    });

    if (segments.length === 0) {
      return false;
    }

    const manualIds = segments
      .filter((segment) => segment.type === CustomerSegmentType.MANUAL)
      .map((segment) => segment.id);

    if (manualIds.length > 0) {
      const manualMatch = await tx.customerSegmentMember.findFirst({
        where: {
          businessId,
          customerId,
          segmentId: { in: manualIds },
        },
        select: { id: true },
      });

      if (manualMatch) {
        return true;
      }
    }

    const dynamicSegments = segments.filter(
      (segment) => segment.type === CustomerSegmentType.DYNAMIC,
    );

    if (dynamicSegments.length === 0) {
      return false;
    }

    const customer = await tx.customer.findFirst({
      where: {
        id: customerId,
        businessId,
        status: CustomerStatus.ACTIVE,
      },
      select: {
        id: true,
        displayName: true,
        phone: true,
        email: true,
        tags: true,
        marketingConsent: true,
        dateOfBirth: true,
        createdAt: true,
      },
    });

    if (!customer) {
      return false;
    }

    const [orders, invoices] = await Promise.all([
      tx.order.findMany({
        where: {
          businessId,
          customerId,
          status: { not: OrderStatus.CANCELLED },
        },
        select: { createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      tx.taxInvoice.findMany({
        where: {
          businessId,
          status: TaxInvoiceStatus.FINALIZED,
          order: { customerId },
        },
        select: { grandTotal: true },
      }),
    ]);

    const fact: CustomerFact = {
      id: customer.id,
      displayName: customer.displayName,
      phone: customer.phone,
      email: customer.email,
      tags: customer.tags,
      marketingConsent: customer.marketingConsent,
      dateOfBirth: customer.dateOfBirth,
      createdAt: customer.createdAt,
      orderCount: orders.length,
      finalizedInvoiceCount: invoices.length,
      lifetimeSpend: invoices.reduce(
        (sum, invoice) => sum + Number(invoice.grandTotal || 0),
        0,
      ),
      lastVisitAt: orders[0]?.createdAt || null,
    };

    for (const segment of dynamicSegments) {
      const rawRules = segment.rules as
        | {
            logic?: CustomerSegmentLogic;
            conditions?: Array<{
              field: CustomerSegmentField;
              operator: CustomerSegmentOperator;
              value?: string | number | boolean;
            }>;
          }
        | null;

      if (!rawRules || !Array.isArray(rawRules.conditions)) {
        continue;
      }

      const rules = this.sanitizeRules(CustomerSegmentType.DYNAMIC, {
        logic:
          rawRules.logic === CustomerSegmentLogic.OR
            ? CustomerSegmentLogic.OR
            : CustomerSegmentLogic.AND,
        conditions: rawRules.conditions,
      });

      if (!rules) {
        continue;
      }

      const matches = rules.conditions.map((condition) =>
        this.conditionMatches(fact, condition),
      );

      const segmentMatches =
        rules.logic === CustomerSegmentLogic.OR
          ? matches.some(Boolean)
          : matches.every(Boolean);

      if (segmentMatches) {
        return true;
      }
    }

    return false;
  }

  async preview(
    businessId: string,
    segmentId: string,
  ) {
    const segment = await this.requireSegment(
      businessId,
      segmentId,
    );

    if (segment.type === CustomerSegmentType.MANUAL) {
      const members = await this.prisma.customerSegmentMember.findMany({
        where: {
          businessId,
          segmentId,
          customer: {
            status: CustomerStatus.ACTIVE,
          },
        },
        orderBy: { createdAt: 'asc' },
        include: {
          customer: {
            select: {
              id: true,
              customerNumber: true,
              displayName: true,
              phone: true,
              email: true,
              panOrVat: true,
              address: true,
              tags: true,
              marketingConsent: true,
              status: true,
              createdAt: true,
              updatedAt: true,
            },
          },
        },
      });

      return {
        segmentId,
        type: segment.type,
        count: members.length,
        items: members
          .slice(0, 100)
          .map((member) =>
            this.serializeCustomer(member.customer),
          ),
        truncated: members.length > 100,
      };
    }

    const rawRules = segment.rules as
      | {
          logic?: CustomerSegmentLogic;
          conditions?: Array<{
            field: CustomerSegmentField;
            operator: CustomerSegmentOperator;
            value?: string | number | boolean;
          }>;
        }
      | null;

    if (
      !rawRules ||
      !Array.isArray(rawRules.conditions) ||
      rawRules.conditions.length < 1
    ) {
      throw new ConflictException(
        'Dynamic segment rules are missing.',
      );
    }

    const rules = this.sanitizeRules(
      CustomerSegmentType.DYNAMIC,
      {
        logic:
          rawRules.logic === CustomerSegmentLogic.OR
            ? CustomerSegmentLogic.OR
            : CustomerSegmentLogic.AND,
        conditions: rawRules.conditions,
      },
    );

    if (!rules) {
      throw new ConflictException(
        'Dynamic segment rules are invalid.',
      );
    }

    const { customers, facts } =
      await this.dynamicFacts(businessId);

    const matched = customers.filter((customer) => {
      const fact = facts.get(customer.id);
      if (!fact) return false;

      const results = rules.conditions.map((condition) =>
        this.conditionMatches(fact, condition),
      );

      return rules.logic === CustomerSegmentLogic.OR
        ? results.some(Boolean)
        : results.every(Boolean);
    });

    return {
      segmentId,
      type: segment.type,
      count: matched.length,
      items: matched
        .slice(0, 100)
        .map((customer) =>
          this.serializeCustomer({
            ...customer,
            status: CustomerStatus.ACTIVE,
          }),
        ),
      truncated: matched.length > 100,
      evaluatedAt: new Date().toISOString(),
    };
  }
}

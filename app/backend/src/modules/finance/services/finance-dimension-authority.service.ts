import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceDimensionStatus,
  FinanceDimensionType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  CreateFinanceDimensionInput,
  FinanceDimensionQuery,
  FinanceMasterDataActorContext,
  UpdateFinanceDimensionInput,
} from "../contracts/finance-master-data.contract";

@Injectable()
export class FinanceDimensionAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  list(businessId: string, query: FinanceDimensionQuery = {}) {
    return this.prisma.financeDimension.findMany({
      where: {
        businessId,
        type: query.type,
        status: query.status,
        ...(query.parentId !== undefined ? { parentId: query.parentId } : {}),
        ...(query.search?.trim()
          ? {
              OR: [
                { code: { contains: query.search.trim(), mode: "insensitive" } },
                { name: { contains: query.search.trim(), mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ type: "asc" }, { code: "asc" }],
      include: { _count: { select: { children: true, journalLines: true } } },
    });
  }

  async create(
    businessId: string,
    input: CreateFinanceDimensionInput,
    actor: FinanceMasterDataActorContext = {},
  ) {
    const code = this.normalizeCode(input.code);
    const name = this.normalizeName(input.name);
    return this.prisma.$transaction(async (tx) => {
      await this.assertBusiness(tx, businessId);
      await this.assertSourceBinding(tx, businessId, input.type, input.sourceEntityId);
      if (input.parentId) await this.assertParent(tx, businessId, input.type, input.parentId);

      const duplicate = await tx.financeDimension.findUnique({
        where: { businessId_type_code: { businessId, type: input.type, code } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException("Finance dimension code already exists for this type.");
      await this.assertSourceNotDuplicated(tx, businessId, input.type, input.sourceEntityId);

      const created = await tx.financeDimension.create({
        data: {
          businessId,
          type: input.type,
          code,
          name,
          sourceEntityId: input.sourceEntityId?.trim() || undefined,
          parentId: input.parentId?.trim() || undefined,
          metadata: input.metadata as Prisma.InputJsonValue | undefined,
        },
      });
      await this.audit(tx, businessId, created.id, "FINANCE_DIMENSION_CREATED", actor, null, created);
      return created;
    });
  }

  async update(
    businessId: string,
    dimensionId: string,
    input: UpdateFinanceDimensionInput,
    actor: FinanceMasterDataActorContext = {},
  ) {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new BadRequestException("Finance dimension expectedVersion is required.");
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeDimension.findFirst({ where: { id: dimensionId, businessId } });
      if (!current) throw new NotFoundException("Finance dimension not found.");
      if (current.status === FinanceDimensionStatus.ARCHIVED) {
        throw new ConflictException("Archived Finance dimensions must be restored before editing.");
      }

      const nextCode = input.code !== undefined ? this.normalizeCode(input.code) : current.code;
      const nextName = input.name !== undefined ? this.normalizeName(input.name) : current.name;
      const nextSource = input.sourceEntityId !== undefined ? input.sourceEntityId?.trim() || null : current.sourceEntityId;
      const nextParent = input.parentId !== undefined ? input.parentId?.trim() || null : current.parentId;

      if (nextCode !== current.code) {
        const duplicate = await tx.financeDimension.findUnique({
          where: { businessId_type_code: { businessId, type: current.type, code: nextCode } },
          select: { id: true },
        });
        if (duplicate && duplicate.id !== current.id) throw new ConflictException("Finance dimension code already exists.");
      }
      if (nextSource !== current.sourceEntityId) {
        await this.assertSourceBinding(tx, businessId, current.type, nextSource ?? undefined);
        await this.assertSourceNotDuplicated(tx, businessId, current.type, nextSource ?? undefined, current.id);
      }
      if (nextParent) {
        if (nextParent === current.id) throw new BadRequestException("Finance dimension cannot be its own parent.");
        await this.assertParent(tx, businessId, current.type, nextParent);
        await this.assertNoCycle(tx, businessId, current.id, nextParent);
      }

      const changed = await tx.financeDimension.updateMany({
        where: { id: current.id, businessId, version: input.expectedVersion },
        data: {
          code: nextCode,
          name: nextName,
          sourceEntityId: nextSource,
          parentId: nextParent,
          metadata:
            input.metadata !== undefined
              ? input.metadata === null
                ? Prisma.DbNull
                : (input.metadata as Prisma.InputJsonValue)
              : undefined,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance dimension changed concurrently.");
      const result = await tx.financeDimension.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, "FINANCE_DIMENSION_UPDATED", actor, current, result);
      return result;
    });
  }

  async archive(
    businessId: string,
    dimensionId: string,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext,
  ) {
    if (!actor.reason?.trim()) throw new BadRequestException("Archive reason is required.");
    return this.changeStatus(businessId, dimensionId, expectedVersion, FinanceDimensionStatus.ARCHIVED, actor);
  }

  async deactivate(
    businessId: string,
    dimensionId: string,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext = {},
  ) {
    return this.changeStatus(businessId, dimensionId, expectedVersion, FinanceDimensionStatus.INACTIVE, actor);
  }

  async restore(
    businessId: string,
    dimensionId: string,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeDimension.findFirst({ where: { id: dimensionId, businessId } });
      if (!current) throw new NotFoundException("Finance dimension not found.");
      if (current.parentId) {
        const parent = await tx.financeDimension.findFirst({ where: { id: current.parentId, businessId } });
        if (!parent || parent.status !== FinanceDimensionStatus.ACTIVE) {
          throw new ConflictException("Restore the parent Finance dimension first.");
        }
      }
      const changed = await tx.financeDimension.updateMany({
        where: { id: current.id, businessId, version: expectedVersion },
        data: {
          status: FinanceDimensionStatus.ACTIVE,
          archivedAt: null,
          archivedReason: null,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance dimension changed concurrently.");
      const result = await tx.financeDimension.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, "FINANCE_DIMENSION_RESTORED", actor, current, result);
      return result;
    });
  }

  private async changeStatus(
    businessId: string,
    dimensionId: string,
    expectedVersion: number,
    status: FinanceDimensionStatus,
    actor: FinanceMasterDataActorContext,
  ) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new BadRequestException("Finance dimension expectedVersion is required.");
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeDimension.findFirst({ where: { id: dimensionId, businessId } });
      if (!current) throw new NotFoundException("Finance dimension not found.");
      const activeChildren = await tx.financeDimension.count({
        where: { businessId, parentId: current.id, status: FinanceDimensionStatus.ACTIVE },
      });
      if (activeChildren > 0) throw new ConflictException("Deactivate/archive child Finance dimensions first.");

      const changed = await tx.financeDimension.updateMany({
        where: { id: current.id, businessId, version: expectedVersion },
        data: {
          status,
          archivedAt: status === FinanceDimensionStatus.ARCHIVED ? new Date() : current.archivedAt,
          archivedReason: status === FinanceDimensionStatus.ARCHIVED ? actor.reason?.trim() : current.archivedReason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance dimension changed concurrently.");
      const result = await tx.financeDimension.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, `FINANCE_DIMENSION_${status}`, actor, current, result);
      return result;
    });
  }

  private normalizeCode(value: string) {
    const code = value?.trim().toUpperCase();
    if (!code || !/^[A-Z0-9][A-Z0-9._-]{1,31}$/.test(code)) {
      throw new BadRequestException("Finance dimension code must be 2-32 letters, digits, dot, dash or underscore.");
    }
    return code;
  }

  private normalizeName(value: string) {
    const name = value?.trim();
    if (!name || name.length > 120) {
      throw new BadRequestException("Finance dimension name is required and must be at most 120 characters.");
    }
    return name;
  }

  private async assertBusiness(tx: Prisma.TransactionClient, businessId: string) {
    if (!businessId?.trim()) throw new BadRequestException("Business identity is required.");
    const exists = await tx.business.findUnique({ where: { id: businessId }, select: { id: true } });
    if (!exists) throw new NotFoundException("Business not found.");
  }

  private async assertParent(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: FinanceDimensionType,
    parentId: string,
  ) {
    const parent = await tx.financeDimension.findFirst({ where: { id: parentId, businessId } });
    if (!parent) throw new NotFoundException("Parent Finance dimension not found.");
    if (parent.type !== type) throw new BadRequestException("Parent and child Finance dimensions must use the same type.");
    if (parent.status !== FinanceDimensionStatus.ACTIVE) throw new ConflictException("Parent Finance dimension must be active.");
  }

  private async assertNoCycle(tx: Prisma.TransactionClient, businessId: string, dimensionId: string, parentId: string) {
    let cursor: string | null = parentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === dimensionId) throw new BadRequestException("Finance dimension hierarchy cannot contain cycles.");
      if (seen.has(cursor)) throw new ConflictException("Existing Finance dimension hierarchy contains a cycle.");
      seen.add(cursor);
      const parent: { parentId: string | null } | null = await tx.financeDimension.findFirst({
        where: { id: cursor, businessId },
        select: { parentId: true },
      });
      cursor = parent?.parentId ?? null;
    }
  }

  private async assertSourceBinding(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: FinanceDimensionType,
    sourceEntityId?: string,
  ) {
    if (!sourceEntityId?.trim()) return;
    if (type === FinanceDimensionType.OUTLET) {
      const outlet = await tx.outlet.findFirst({ where: { id: sourceEntityId, businessId }, select: { id: true } });
      if (!outlet) throw new NotFoundException("Finance OUTLET dimension source does not belong to this business.");
    }
    if (type === FinanceDimensionType.DEPARTMENT) {
      const department = await tx.productionDepartment.findFirst({ where: { id: sourceEntityId, businessId }, select: { id: true } });
      if (!department) throw new NotFoundException("Finance DEPARTMENT dimension source does not belong to this business.");
    }
  }

  private async assertSourceNotDuplicated(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: FinanceDimensionType,
    sourceEntityId?: string,
    excludeId?: string,
  ) {
    if (!sourceEntityId?.trim()) return;
    const duplicate = await tx.financeDimension.findFirst({
      where: {
        businessId,
        type,
        sourceEntityId,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException("This operational source is already bound to a Finance dimension.");
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceMasterDataActorContext,
    beforeState: unknown,
    afterState: unknown,
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_DIMENSION",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason?.trim() || undefined,
        beforeState: beforeState == null ? undefined : this.toJson(beforeState),
        afterState: afterState == null ? undefined : this.toJson(afterState),
      },
    });
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}

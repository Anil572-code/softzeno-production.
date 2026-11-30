import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceAccount,
  FinanceAccountStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  CreateFinanceAccountInput,
  FinanceAccountQuery,
  FinanceMasterDataActorContext,
  UpdateFinanceAccountInput,
} from "../contracts/finance-master-data.contract";

@Injectable()
export class FinanceAccountAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  list(businessId: string, query: FinanceAccountQuery = {}) {
    return this.prisma.financeAccount.findMany({
      where: {
        businessId,
        class: query.accountClass,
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
      orderBy: [{ code: "asc" }, { name: "asc" }],
      include: {
        roleMappings: { where: { isActive: true }, select: { roleKey: true } },
        _count: { select: { children: true, journalLines: true, openingBalanceLines: true } },
      },
    });
  }

  async getRequired(businessId: string, accountId: string): Promise<FinanceAccount> {
    const account = await this.prisma.financeAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) throw new NotFoundException("Finance account not found.");
    return account;
  }

  async create(
    businessId: string,
    input: CreateFinanceAccountInput,
    actor: FinanceMasterDataActorContext = {},
  ): Promise<FinanceAccount> {
    const normalized = this.normalizeCreate(input);
    return this.prisma.$transaction(async (tx) => {
      await this.assertBusiness(tx, businessId);
      if (normalized.parentId) {
        await this.assertParent(tx, businessId, normalized.parentId, normalized.accountClass);
      }
      const duplicate = await tx.financeAccount.findUnique({
        where: { businessId_code: { businessId, code: normalized.code } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException("Finance account code already exists.");

      const created = await tx.financeAccount.create({
        data: {
          businessId,
          code: normalized.code,
          name: normalized.name,
          class: normalized.accountClass,
          normalBalance: normalized.normalBalance,
          cashFlowClass: normalized.cashFlowClass,
          parentId: normalized.parentId,
          isPostingAccount: normalized.isPostingAccount,
          allowManualPosting: normalized.isPostingAccount
            ? normalized.allowManualPosting
            : false,
          description: normalized.description,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      await this.audit(tx, businessId, created.id, "FINANCE_ACCOUNT_CREATED", actor, null, created);
      return created;
    });
  }

  async update(
    businessId: string,
    accountId: string,
    input: UpdateFinanceAccountInput,
    actor: FinanceMasterDataActorContext = {},
  ): Promise<FinanceAccount> {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new BadRequestException("Finance account expectedVersion is required.");
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!current) throw new NotFoundException("Finance account not found.");
      if (current.status === FinanceAccountStatus.ARCHIVED) {
        throw new ConflictException("Archived Finance accounts must be restored before editing.");
      }

      const nextCode = input.code !== undefined ? this.normalizeCode(input.code) : current.code;
      const nextName = input.name !== undefined ? this.normalizeName(input.name) : current.name;
      const nextClass = input.accountClass ?? current.class;
      const nextNormal = input.normalBalance ?? current.normalBalance;
      const nextPosting = input.isPostingAccount ?? current.isPostingAccount;
      const nextManual = nextPosting
        ? input.allowManualPosting ?? current.allowManualPosting
        : false;
      const nextParentId = input.parentId !== undefined ? input.parentId ?? null : current.parentId;

      const structuralChange =
        nextCode !== current.code ||
        nextClass !== current.class ||
        nextNormal !== current.normalBalance ||
        nextPosting !== current.isPostingAccount ||
        nextParentId !== current.parentId;

      if (structuralChange) {
        const usage = await tx.financeAccount.findUnique({
          where: { id: current.id },
          select: {
            _count: {
              select: { journalLines: true, openingBalanceLines: true, roleMappings: true },
            },
          },
        });
        if (
          usage &&
          (usage._count.journalLines > 0 || usage._count.openingBalanceLines > 0)
        ) {
          throw new ConflictException(
            "Finance account structure is immutable after accounting/opening-balance history exists.",
          );
        }
        if (usage && usage._count.roleMappings > 0 && (nextClass !== current.class || nextNormal !== current.normalBalance)) {
          throw new ConflictException(
            "Remove or remap Finance account roles before changing class or normal balance.",
          );
        }
      }

      if (nextCode !== current.code) {
        const duplicate = await tx.financeAccount.findUnique({
          where: { businessId_code: { businessId, code: nextCode } },
          select: { id: true },
        });
        if (duplicate && duplicate.id !== current.id) {
          throw new ConflictException("Finance account code already exists.");
        }
      }
      if (nextParentId) {
        if (nextParentId === current.id) {
          throw new BadRequestException("Finance account cannot be its own parent.");
        }
        await this.assertParent(tx, businessId, nextParentId, nextClass);
        await this.assertNoCycle(tx, businessId, current.id, nextParentId);
      }
      if (!nextPosting) {
        const children = await tx.financeAccount.count({
          where: { parentId: current.id, businessId, status: FinanceAccountStatus.ACTIVE },
        });
        // A header with children is valid; this branch only documents the intentional behavior.
        void children;
      } else {
        const children = await tx.financeAccount.count({
          where: { parentId: current.id, businessId },
        });
        if (children > 0) {
          throw new ConflictException("An account with child accounts cannot become a posting account.");
        }
      }

      const updated = await tx.financeAccount.updateMany({
        where: { id: current.id, businessId, version: input.expectedVersion },
        data: {
          code: nextCode,
          name: nextName,
          class: nextClass,
          normalBalance: nextNormal,
          cashFlowClass:
            input.cashFlowClass !== undefined ? input.cashFlowClass : current.cashFlowClass,
          parentId: nextParentId,
          isPostingAccount: nextPosting,
          allowManualPosting: nextManual,
          description: input.description !== undefined ? input.description : current.description,
          version: { increment: 1 },
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException("Finance account changed concurrently. Refresh and retry.");
      }
      const result = await tx.financeAccount.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, "FINANCE_ACCOUNT_UPDATED", actor, current, result);
      return result;
    });
  }

  async deactivate(
    businessId: string,
    accountId: string,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext = {},
  ): Promise<FinanceAccount> {
    return this.changeStatus(businessId, accountId, expectedVersion, FinanceAccountStatus.INACTIVE, actor);
  }

  async archive(
    businessId: string,
    accountId: string,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext,
  ): Promise<FinanceAccount> {
    if (!actor.reason?.trim()) throw new BadRequestException("Archive reason is required.");
    return this.changeStatus(businessId, accountId, expectedVersion, FinanceAccountStatus.ARCHIVED, actor);
  }

  async restore(
    businessId: string,
    accountId: string,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext = {},
  ): Promise<FinanceAccount> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccount.findFirst({ where: { id: accountId, businessId } });
      if (!current) throw new NotFoundException("Finance account not found.");
      if (current.parentId) {
        const parent = await tx.financeAccount.findFirst({ where: { id: current.parentId, businessId } });
        if (!parent || parent.status !== FinanceAccountStatus.ACTIVE) {
          throw new ConflictException("Restore the parent Finance account first.");
        }
      }
      const changed = await tx.financeAccount.updateMany({
        where: { id: current.id, businessId, version: expectedVersion },
        data: {
          status: FinanceAccountStatus.ACTIVE,
          archivedAt: null,
          archivedReason: null,
          version: { increment: 1 },
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance account changed concurrently.");
      const result = await tx.financeAccount.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, "FINANCE_ACCOUNT_RESTORED", actor, current, result);
      return result;
    });
  }

  private async changeStatus(
    businessId: string,
    accountId: string,
    expectedVersion: number,
    status: FinanceAccountStatus,
    actor: FinanceMasterDataActorContext,
  ): Promise<FinanceAccount> {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new BadRequestException("Finance account expectedVersion is required.");
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccount.findFirst({ where: { id: accountId, businessId } });
      if (!current) throw new NotFoundException("Finance account not found.");
      const activeRoles = await tx.financeAccountRoleMap.count({
        where: { businessId, accountId: current.id, isActive: true },
      });
      if (activeRoles > 0) {
        throw new ConflictException("Remap/deactivate active Finance account roles before changing account status.");
      }
      const activeChildren = await tx.financeAccount.count({
        where: { businessId, parentId: current.id, status: FinanceAccountStatus.ACTIVE },
      });
      if (activeChildren > 0) {
        throw new ConflictException("Deactivate/archive active child accounts first.");
      }
      const changed = await tx.financeAccount.updateMany({
        where: { id: current.id, businessId, version: expectedVersion },
        data: {
          status,
          archivedAt: status === FinanceAccountStatus.ARCHIVED ? new Date() : current.archivedAt,
          archivedReason:
            status === FinanceAccountStatus.ARCHIVED ? actor.reason?.trim() : current.archivedReason,
          version: { increment: 1 },
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance account changed concurrently.");
      const result = await tx.financeAccount.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, `FINANCE_ACCOUNT_${status}`, actor, current, result);
      return result;
    });
  }

  private normalizeCreate(input: CreateFinanceAccountInput) {
    const isPostingAccount = input.isPostingAccount ?? true;
    return {
      code: this.normalizeCode(input.code),
      name: this.normalizeName(input.name),
      accountClass: input.accountClass,
      normalBalance: input.normalBalance,
      cashFlowClass: input.cashFlowClass,
      parentId: input.parentId?.trim() || undefined,
      isPostingAccount,
      allowManualPosting: isPostingAccount ? input.allowManualPosting ?? true : false,
      description: input.description?.trim() || undefined,
    };
  }

  private normalizeCode(value: string): string {
    const code = value?.trim().toUpperCase();
    if (!code || !/^[A-Z0-9][A-Z0-9._-]{1,31}$/.test(code)) {
      throw new BadRequestException("Finance account code must be 2-32 letters, digits, dot, dash or underscore.");
    }
    return code;
  }

  private normalizeName(value: string): string {
    const name = value?.trim();
    if (!name || name.length > 120) {
      throw new BadRequestException("Finance account name is required and must be at most 120 characters.");
    }
    return name;
  }

  private async assertBusiness(tx: Prisma.TransactionClient, businessId: string): Promise<void> {
    if (!businessId?.trim()) throw new BadRequestException("Business identity is required.");
    const business = await tx.business.findUnique({ where: { id: businessId }, select: { id: true } });
    if (!business) throw new NotFoundException("Business not found.");
  }

  private async assertParent(
    tx: Prisma.TransactionClient,
    businessId: string,
    parentId: string,
    accountClass: FinanceAccount["class"],
  ): Promise<void> {
    const parent = await tx.financeAccount.findFirst({ where: { id: parentId, businessId } });
    if (!parent) throw new NotFoundException("Parent Finance account not found.");
    if (parent.class !== accountClass) {
      throw new BadRequestException("Parent and child Finance accounts must use the same account class.");
    }
    if (parent.status !== FinanceAccountStatus.ACTIVE) {
      throw new ConflictException("Parent Finance account must be active.");
    }
    if (parent.isPostingAccount) {
      throw new ConflictException("A posting account cannot also be a parent account.");
    }
  }

  private async assertNoCycle(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountId: string,
    parentId: string,
  ): Promise<void> {
    let cursor: string | null = parentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === accountId) throw new BadRequestException("Finance account hierarchy cannot contain cycles.");
      if (seen.has(cursor)) throw new ConflictException("Existing Finance account hierarchy contains a cycle.");
      seen.add(cursor);
      const parent: { parentId: string | null } | null = await tx.financeAccount.findFirst({
        where: { id: cursor, businessId },
        select: { parentId: true },
      });
      cursor = parent?.parentId ?? null;
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceMasterDataActorContext,
    beforeState: unknown,
    afterState: unknown,
  ): Promise<void> {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_ACCOUNT",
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

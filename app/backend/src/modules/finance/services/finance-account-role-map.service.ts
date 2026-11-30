import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { FinanceAccountStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_ACCOUNT_ROLE_SPECIFICATIONS,
} from "../constants/finance-master-data.constants";
import { FinanceAccountRoleKey } from "../constants/finance-foundation.constants";
import {
  AssignFinanceAccountRoleInput,
  FinanceMasterDataActorContext,
} from "../contracts/finance-master-data.contract";

@Injectable()
export class FinanceAccountRoleMapService {
  constructor(private readonly prisma: PrismaService) {}

  list(businessId: string) {
    return this.prisma.financeAccountRoleMap.findMany({
      where: { businessId },
      orderBy: { roleKey: "asc" },
      include: { account: true },
    });
  }

  async resolveActive(businessId: string, roleKey: FinanceAccountRoleKey) {
    const mapping = await this.prisma.financeAccountRoleMap.findUnique({
      where: { businessId_roleKey: { businessId, roleKey } },
      include: { account: true },
    });
    if (!mapping || !mapping.isActive || mapping.account.status !== FinanceAccountStatus.ACTIVE) {
      throw new NotFoundException(`Active Finance account role is not configured: ${roleKey}`);
    }
    return mapping;
  }

  async assign(
    businessId: string,
    input: AssignFinanceAccountRoleInput,
    actor: FinanceMasterDataActorContext = {},
  ) {
    const specification = FINANCE_ACCOUNT_ROLE_SPECIFICATIONS[input.roleKey];
    if (!specification) throw new BadRequestException("Unknown Finance account role.");

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.financeAccount.findFirst({
        where: { id: input.accountId, businessId },
      });
      if (!account) throw new NotFoundException("Finance account not found.");
      if (account.status !== FinanceAccountStatus.ACTIVE) {
        throw new ConflictException("Finance account role target must be active.");
      }
      if (!account.isPostingAccount) {
        throw new ConflictException("Finance account role target must be a posting account.");
      }
      if (account.class !== specification.accountClass || account.normalBalance !== specification.normalBalance) {
        throw new BadRequestException(
          `Finance account role ${input.roleKey} requires ${specification.accountClass}/${specification.normalBalance}.`,
        );
      }

      const current = await tx.financeAccountRoleMap.findUnique({
        where: { businessId_roleKey: { businessId, roleKey: input.roleKey } },
      });
      if (current) {
        if (input.expectedVersion === undefined) {
          throw new ConflictException("expectedVersion is required when remapping an existing Finance role.");
        }
        const changed = await tx.financeAccountRoleMap.updateMany({
          where: { id: current.id, businessId, version: input.expectedVersion },
          data: {
            accountId: account.id,
            description: input.description?.trim() || specification.description,
            isActive: true,
            version: { increment: 1 },
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });
        if (changed.count !== 1) throw new ConflictException("Finance account role changed concurrently.");
        const result = await tx.financeAccountRoleMap.findUniqueOrThrow({ where: { id: current.id } });
        await this.audit(tx, businessId, current.id, "FINANCE_ACCOUNT_ROLE_REMAPPED", actor, current, result);
        return result;
      }

      const created = await tx.financeAccountRoleMap.create({
        data: {
          businessId,
          roleKey: input.roleKey,
          accountId: account.id,
          description: input.description?.trim() || specification.description,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      await this.audit(tx, businessId, created.id, "FINANCE_ACCOUNT_ROLE_ASSIGNED", actor, null, created);
      return created;
    });
  }

  async deactivate(
    businessId: string,
    roleKey: FinanceAccountRoleKey,
    expectedVersion: number,
    actor: FinanceMasterDataActorContext,
  ) {
    if (!actor.reason?.trim()) throw new BadRequestException("Role deactivation reason is required.");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccountRoleMap.findUnique({
        where: { businessId_roleKey: { businessId, roleKey } },
      });
      if (!current) throw new NotFoundException("Finance account role mapping not found.");
      const changed = await tx.financeAccountRoleMap.updateMany({
        where: { id: current.id, businessId, version: expectedVersion },
        data: {
          isActive: false,
          version: { increment: 1 },
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance account role changed concurrently.");
      const result = await tx.financeAccountRoleMap.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, "FINANCE_ACCOUNT_ROLE_DEACTIVATED", actor, current, result);
      return result;
    });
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
        entityType: "FINANCE_ACCOUNT_ROLE",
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

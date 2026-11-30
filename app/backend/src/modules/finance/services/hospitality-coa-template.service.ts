import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_ACCOUNT_ROLE_SPECIFICATIONS,
  FINANCE_MASTER_DATA_VERSION,
  HOSPITALITY_COA_TEMPLATE,
} from "../constants/finance-master-data.constants";
import {
  FinanceMasterDataActorContext,
  HospitalityTemplateProvisionResult,
} from "../contracts/finance-master-data.contract";

@Injectable()
export class HospitalityCoaTemplateService {
  constructor(private readonly prisma: PrismaService) {}

  descriptor() {
    return {
      version: FINANCE_MASTER_DATA_VERSION,
      accountCount: HOSPITALITY_COA_TEMPLATE.length,
      roleCount: HOSPITALITY_COA_TEMPLATE.filter((account) => account.roleKey).length,
      accountCodes: HOSPITALITY_COA_TEMPLATE.map((account) => account.code),
      roleKeys: HOSPITALITY_COA_TEMPLATE.flatMap((account) =>
        account.roleKey ? [account.roleKey] : [],
      ),
    };
  }

  /**
   * Explicit one-time initializer. It intentionally refuses a non-empty chart
   * instead of silently merging a template into customized accounting data.
   */
  async provisionEmptyBusiness(
    businessId: string,
    actor: FinanceMasterDataActorContext = {},
  ): Promise<HospitalityTemplateProvisionResult> {
    return this.prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({ where: { id: businessId }, select: { id: true } });
      if (!business) throw new NotFoundException("Business not found.");

      const existingAccounts = await tx.financeAccount.count({ where: { businessId } });
      const existingRoles = await tx.financeAccountRoleMap.count({ where: { businessId } });
      if (existingAccounts > 0 || existingRoles > 0) {
        throw new ConflictException(
          "Hospitality Chart of Accounts template can initialize only an empty Finance chart. Existing Finance master data is preserved.",
        );
      }

      const idsByCode = new Map<string, string>();
      const roleKeys: string[] = [];
      for (const definition of HOSPITALITY_COA_TEMPLATE) {
        const parentId = definition.parentCode ? idsByCode.get(definition.parentCode) : undefined;
        if (definition.parentCode && !parentId) {
          throw new ConflictException(`Finance template parent is missing: ${definition.parentCode}`);
        }
        const created = await tx.financeAccount.create({
          data: {
            businessId,
            code: definition.code,
            name: definition.name,
            class: definition.accountClass,
            normalBalance: definition.normalBalance,
            cashFlowClass: definition.cashFlowClass,
            parentId,
            isPostingAccount: definition.isPostingAccount,
            allowManualPosting: definition.allowManualPosting,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });
        idsByCode.set(definition.code, created.id);

        if (definition.roleKey) {
          const specification = FINANCE_ACCOUNT_ROLE_SPECIFICATIONS[definition.roleKey];
          await tx.financeAccountRoleMap.create({
            data: {
              businessId,
              roleKey: definition.roleKey,
              accountId: created.id,
              description: specification.description,
              createdById: actor.actorUserId,
              createdByName: actor.actorName,
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
          roleKeys.push(definition.roleKey);
        }
      }

      await tx.financeAuditEvent.create({
        data: {
          businessId,
          entityType: "FINANCE_CHART_OF_ACCOUNTS",
          entityId: businessId,
          action: "HOSPITALITY_COA_TEMPLATE_PROVISIONED",
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason: actor.reason?.trim() || undefined,
          afterState: {
            version: FINANCE_MASTER_DATA_VERSION,
            accountCount: HOSPITALITY_COA_TEMPLATE.length,
            roleMappingCount: roleKeys.length,
            roleKeys,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        businessId,
        accountCount: HOSPITALITY_COA_TEMPLATE.length,
        roleMappingCount: roleKeys.length,
        roleKeys: roleKeys as HospitalityTemplateProvisionResult["roleKeys"],
      };
    });
  }
}

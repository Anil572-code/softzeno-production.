import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceCashFlowClass,
  FinanceNormalBalance,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_ACCOUNT_ROLES,
  FinanceAccountRoleKey,
} from "../constants/finance-foundation.constants";
import {
  FINANCE_ACCOUNT_ROLE_SPECIFICATIONS,
} from "../constants/finance-master-data.constants";
import { FinanceMasterDataActorContext } from "../contracts/finance-master-data.contract";

const PAYMENT_SETTLEMENT_FOUNDATION_VERSION = "PAY1-C2B1-1.0.0" as const;
const FOUNDATION_ENTITY_TYPE = "FINANCE_PAYMENT_SETTLEMENT_FOUNDATION";
const FOUNDATION_ACTION = "FINANCE_PAYMENT_SETTLEMENT_FOUNDATION_UPGRADED";

type RequiredPaymentRoleDefinition = {
  roleKey: FinanceAccountRoleKey;
  code: string;
  name: string;
};

const REQUIRED_PAYMENT_ROLES: readonly RequiredPaymentRoleDefinition[] = [
  {
    roleKey: FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING,
    code: "1135",
    name: "Digital Payment Clearing",
  },
  {
    roleKey: FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING,
    code: "1145",
    name: "Cheques in Hand",
  },
] as const;

@Injectable()
export class FinancePaymentSettlementFoundationService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) throw new NotFoundException("Business not found.");

    const anchor = await this.inspectAnchor(businessId);
    const roleResults = [];
    const blockers = [...anchor.blockers];

    for (const definition of REQUIRED_PAYMENT_ROLES) {
      const mapped = await this.prisma.financeAccountRoleMap.findUnique({
        where: {
          businessId_roleKey: {
            businessId,
            roleKey: definition.roleKey,
          },
        },
        include: { account: true },
      });

      if (mapped) {
        const issue = this.mappingIssue(mapped, anchor.parentId);
        if (issue) blockers.push(`${definition.roleKey}: ${issue}`);
        roleResults.push({
          roleKey: definition.roleKey,
          accountCode: mapped.account.code,
          accountName: mapped.account.name,
          state: issue ? "MAPPED_INVALID" : "READY",
          issue,
        });
        continue;
      }

      const account = await this.prisma.financeAccount.findUnique({
        where: {
          businessId_code: {
            businessId,
            code: definition.code,
          },
        },
      });

      if (!account) {
        roleResults.push({
          roleKey: definition.roleKey,
          accountCode: definition.code,
          accountName: definition.name,
          state: anchor.parentId ? "CREATE_ACCOUNT_AND_ROLE" : "BLOCKED",
          issue: anchor.parentId ? null : "Current-assets parent could not be resolved.",
        });
        continue;
      }

      const issue = this.accountIssue(account, anchor.parentId);
      if (issue) blockers.push(`${definition.roleKey}: ${issue}`);
      roleResults.push({
        roleKey: definition.roleKey,
        accountCode: account.code,
        accountName: account.name,
        state: issue ? "ACCOUNT_CONFLICT" : "ASSIGN_EXISTING_ACCOUNT",
        issue,
      });
    }

    const ready =
      blockers.length === 0 &&
      roleResults.every((entry) => entry.state === "READY");
    const canUpgrade =
      blockers.length === 0 &&
      roleResults.some((entry) => entry.state !== "READY");

    return {
      version: PAYMENT_SETTLEMENT_FOUNDATION_VERSION,
      ready,
      canUpgrade,
      anchor,
      roles: roleResults,
      blockers,
    };
  }

  async upgrade(
    businessId: string,
    actor: FinanceMasterDataActorContext = {},
  ) {
    const reason = String(actor.reason ?? "").trim();
    if (reason.length < 10) {
      throw new BadRequestException(
        "Payment-settlement Finance foundation upgrade requires a detailed reason of at least 10 characters.",
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(
          hashtext(${"SOFTZENO:FINANCE_PAYMENT_SETTLEMENT_FOUNDATION"}),
          hashtext(${businessId})
        )
      `;

      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { id: true },
      });
      if (!business) throw new NotFoundException("Business not found.");

      const anchor = await this.inspectAnchorWithClient(tx, businessId);
      if (anchor.blockers.length > 0 || !anchor.parentId) {
        throw new ConflictException(
          `Payment-settlement Finance foundation cannot be upgraded: ${anchor.blockers.join(" ") || "Current-assets parent could not be resolved."}`,
        );
      }

      const createdAccounts: string[] = [];
      const reusedAccounts: string[] = [];
      const createdRoles: string[] = [];
      const existingRoles: string[] = [];

      for (const definition of REQUIRED_PAYMENT_ROLES) {
        const mapped = await tx.financeAccountRoleMap.findUnique({
          where: {
            businessId_roleKey: {
              businessId,
              roleKey: definition.roleKey,
            },
          },
          include: { account: true },
        });

        if (mapped) {
          const issue = this.mappingIssue(mapped, anchor.parentId);
          if (issue) {
            throw new ConflictException(
              `Finance role ${definition.roleKey} requires manual review: ${issue}`,
            );
          }
          existingRoles.push(definition.roleKey);
          continue;
        }

        let account = await tx.financeAccount.findUnique({
          where: {
            businessId_code: {
              businessId,
              code: definition.code,
            },
          },
        });

        if (account) {
          const issue = this.accountIssue(account, anchor.parentId);
          if (issue) {
            throw new ConflictException(
              `Finance account ${definition.code} conflicts with PAY1 settlement foundation: ${issue}`,
            );
          }
          reusedAccounts.push(account.id);
        } else {
          account = await tx.financeAccount.create({
            data: {
              businessId,
              code: definition.code,
              name: definition.name,
              class: FinanceAccountClass.ASSET,
              normalBalance: FinanceNormalBalance.DEBIT,
              cashFlowClass: FinanceCashFlowClass.OPERATING,
              parentId: anchor.parentId,
              isPostingAccount: true,
              allowManualPosting: false,
              description:
                FINANCE_ACCOUNT_ROLE_SPECIFICATIONS[definition.roleKey].description,
              createdById: actor.actorUserId,
              createdByName: actor.actorName,
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
          createdAccounts.push(account.id);
        }

        await tx.financeAccountRoleMap.create({
          data: {
            businessId,
            roleKey: definition.roleKey,
            accountId: account.id,
            description:
              FINANCE_ACCOUNT_ROLE_SPECIFICATIONS[definition.roleKey].description,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });
        createdRoles.push(definition.roleKey);
      }

      const idempotentReplay = createdRoles.length === 0;
      if (!idempotentReplay) {
        await tx.financeAuditEvent.create({
          data: {
            businessId,
            entityType: FOUNDATION_ENTITY_TYPE,
            entityId: businessId,
            action: FOUNDATION_ACTION,
            actorUserId: actor.actorUserId,
            actorName: actor.actorName,
            reason,
            metadata: {
              version: PAYMENT_SETTLEMENT_FOUNDATION_VERSION,
              createdAccounts,
              reusedAccounts,
              createdRoles,
              existingRoles,
              anchorParentId: anchor.parentId,
              policy: "ADDITIVE_NO_HISTORICAL_REWRITE",
            } as Prisma.InputJsonValue,
          },
        });
      }

      return {
        version: PAYMENT_SETTLEMENT_FOUNDATION_VERSION,
        idempotentReplay,
        createdAccounts,
        reusedAccounts,
        createdRoles,
        existingRoles,
      };
    });

    return {
      ...result,
      status: await this.preview(businessId),
    };
  }

  private async inspectAnchor(businessId: string) {
    return this.inspectAnchorWithClient(this.prisma, businessId);
  }

  private async inspectAnchorWithClient(
    client: Pick<
      Prisma.TransactionClient,
      "financeAccountRoleMap" | "financeAccount"
    >,
    businessId: string,
  ) {
    const [qr, card] = await Promise.all([
      client.financeAccountRoleMap.findUnique({
        where: {
          businessId_roleKey: {
            businessId,
            roleKey: FINANCE_ACCOUNT_ROLES.QR_CLEARING,
          },
        },
        include: { account: true },
      }),
      client.financeAccountRoleMap.findUnique({
        where: {
          businessId_roleKey: {
            businessId,
            roleKey: FINANCE_ACCOUNT_ROLES.CARD_CLEARING,
          },
        },
        include: { account: true },
      }),
    ]);

    const blockers: string[] = [];
    if (!qr || !qr.isActive || qr.account.status !== FinanceAccountStatus.ACTIVE) {
      blockers.push("Active QR_CLEARING Finance role is required as a current-assets anchor.");
    }
    if (!card || !card.isActive || card.account.status !== FinanceAccountStatus.ACTIVE) {
      blockers.push("Active CARD_CLEARING Finance role is required as a current-assets anchor.");
    }

    const parentId =
      qr?.account.parentId &&
      card?.account.parentId &&
      qr.account.parentId === card.account.parentId
        ? qr.account.parentId
        : null;

    if (!parentId && qr && card) {
      blockers.push(
        "QR_CLEARING and CARD_CLEARING must share the same current-assets parent before automated PAY1 role provisioning.",
      );
    }

    let parent = null;
    if (parentId) {
      parent = await client.financeAccount.findFirst({
        where: { id: parentId, businessId },
      });
      if (
        !parent ||
        parent.status !== FinanceAccountStatus.ACTIVE ||
        parent.class !== FinanceAccountClass.ASSET ||
        parent.isPostingAccount
      ) {
        blockers.push(
          "Resolved current-assets parent must be an active non-posting ASSET account.",
        );
      }
    }

    return {
      qrClearingAccountId: qr?.accountId ?? null,
      cardClearingAccountId: card?.accountId ?? null,
      parentId: parent?.id ?? null,
      parentCode: parent?.code ?? null,
      parentName: parent?.name ?? null,
      blockers,
    };
  }

  private mappingIssue(
    mapping: {
      isActive: boolean;
      account: {
        status: FinanceAccountStatus;
        class: FinanceAccountClass;
        normalBalance: FinanceNormalBalance;
        isPostingAccount: boolean;
        allowManualPosting: boolean;
        parentId: string | null;
      };
    },
    expectedParentId: string | null,
  ) {
    if (!mapping.isActive) return "Role mapping is inactive.";
    return this.accountIssue(mapping.account, expectedParentId);
  }

  private accountIssue(
    account: {
      status: FinanceAccountStatus;
      class: FinanceAccountClass;
      normalBalance: FinanceNormalBalance;
      isPostingAccount: boolean;
      allowManualPosting: boolean;
      parentId: string | null;
    },
    expectedParentId: string | null,
  ) {
    if (account.status !== FinanceAccountStatus.ACTIVE) {
      return "Account is not active.";
    }
    if (account.class !== FinanceAccountClass.ASSET) {
      return "Account must be ASSET class.";
    }
    if (account.normalBalance !== FinanceNormalBalance.DEBIT) {
      return "Account must use DEBIT normal balance.";
    }
    if (!account.isPostingAccount) {
      return "Account must be a posting account.";
    }
    if (account.allowManualPosting) {
      return "Settlement control account must not allow manual posting.";
    }
    if (!expectedParentId || account.parentId !== expectedParentId) {
      return "Account must share the canonical current-assets parent used by QR/Card clearing.";
    }
    return null;
  }
}

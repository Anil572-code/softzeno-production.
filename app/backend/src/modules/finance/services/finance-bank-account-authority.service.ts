import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceBankAccount,
  FinanceBankAccountStatus,
  FinanceBankAccountType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";

export type FinanceBankAccountActor = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

export type FinanceBankAccountCreateInput = {
  bankName?: unknown;
  accountName?: unknown;
  accountNumber?: unknown;
  branchName?: unknown;
  accountType?: unknown;
  currency?: unknown;
  isPrimary?: unknown;
  note?: unknown;
};

export type FinanceBankAccountUpdateInput =
  FinanceBankAccountCreateInput & {
    expectedVersion?: unknown;
  };

@Injectable()
export class FinanceBankAccountAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    businessId: string,
    query: {
      status?: FinanceBankAccountStatus;
      search?: string;
    } = {},
  ) {
    const search = query.search?.trim();
    return this.prisma.financeBankAccount.findMany({
      where: {
        businessId,
        status: query.status,
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: "insensitive" } },
                { bankName: { contains: search, mode: "insensitive" } },
                { accountName: { contains: search, mode: "insensitive" } },
                { accountNumber: { contains: search, mode: "insensitive" } },
                { branchName: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        financeControlAccount: {
          select: {
            id: true,
            code: true,
            name: true,
            class: true,
            status: true,
          },
        },
        _count: {
          select: {
            settlementBatches: true,
          },
        },
      },
      orderBy: [
        { isPrimary: "desc" },
        { status: "asc" },
        { bankName: "asc" },
        { accountName: "asc" },
        { code: "asc" },
      ],
    });
  }

  async getRequired(businessId: string, bankAccountId: string) {
    const row = await this.prisma.financeBankAccount.findFirst({
      where: {
        id: bankAccountId,
        businessId,
      },
      include: {
        financeControlAccount: {
          select: {
            id: true,
            code: true,
            name: true,
            class: true,
            status: true,
          },
        },
        _count: {
          select: {
            settlementBatches: true,
          },
        },
      },
    });

    if (!row) {
      throw new NotFoundException("Finance bank account not found.");
    }

    return row;
  }

  async create(
    businessId: string,
    input: FinanceBankAccountCreateInput,
    actor: FinanceBankAccountActor = {},
  ) {
    const normalized = this.normalizeCreate(input);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);
        await this.assertBusiness(tx, businessId);

        const bankRole = await this.getBankRole(tx, businessId);
        const duplicate = normalized.accountNumber
          ? await tx.financeBankAccount.findFirst({
              where: {
                businessId,
                bankName: {
                  equals: normalized.bankName,
                  mode: "insensitive",
                },
                accountNumber: normalized.accountNumber,
                status: {
                  not: FinanceBankAccountStatus.ARCHIVED,
                },
              },
              select: { id: true, code: true },
            })
          : null;

        if (duplicate) {
          throw new ConflictException(
            `This bank account already exists as ${duplicate.code}.`,
          );
        }

        const activeCount = await tx.financeBankAccount.count({
          where: {
            businessId,
            status: FinanceBankAccountStatus.ACTIVE,
          },
        });

        const shouldBePrimary =
          normalized.isPrimary !== undefined
            ? normalized.isPrimary
            : activeCount === 0;

        if (shouldBePrimary) {
          await tx.financeBankAccount.updateMany({
            where: {
              businessId,
              status: FinanceBankAccountStatus.ACTIVE,
              isPrimary: true,
            },
            data: {
              isPrimary: false,
              version: { increment: 1 },
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
        }

        const code = await this.nextCode(tx, businessId);

        const created = await tx.financeBankAccount.create({
          data: {
            businessId,
            code,
            bankName: normalized.bankName,
            accountName: normalized.accountName,
            accountNumber: normalized.accountNumber,
            branchName: normalized.branchName,
            accountType: normalized.accountType,
            currency: normalized.currency,
            financeControlAccountId: bankRole.accountId,
            isPrimary: shouldBePrimary,
            note: normalized.note,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
          include: {
            financeControlAccount: {
              select: {
                id: true,
                code: true,
                name: true,
                class: true,
                status: true,
              },
            },
            _count: {
              select: {
                settlementBatches: true,
              },
            },
          },
        });

        await this.audit(
          tx,
          businessId,
          created.id,
          "FINANCE_BANK_ACCOUNT_CREATED",
          actor,
          null,
          created,
        );

        return created;
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async update(
    businessId: string,
    bankAccountId: string,
    input: FinanceBankAccountUpdateInput,
    actor: FinanceBankAccountActor = {},
  ) {
    const expectedVersion = this.expectedVersion(input.expectedVersion);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);

        const current = await tx.financeBankAccount.findFirst({
          where: {
            id: bankAccountId,
            businessId,
          },
        });

        if (!current) {
          throw new NotFoundException("Finance bank account not found.");
        }

        if (current.status === FinanceBankAccountStatus.ARCHIVED) {
          throw new ConflictException(
            "Archived bank accounts must be restored before editing.",
          );
        }

        const next = this.normalizeUpdate(current, input);

        if (next.accountNumber) {
          const duplicate = await tx.financeBankAccount.findFirst({
            where: {
              businessId,
              id: { not: current.id },
              bankName: {
                equals: next.bankName,
                mode: "insensitive",
              },
              accountNumber: next.accountNumber,
              status: {
                not: FinanceBankAccountStatus.ARCHIVED,
              },
            },
            select: { id: true, code: true },
          });

          if (duplicate) {
            throw new ConflictException(
              `This bank account already exists as ${duplicate.code}.`,
            );
          }
        }

        const changed = await tx.financeBankAccount.updateMany({
          where: {
            id: current.id,
            businessId,
            version: expectedVersion,
          },
          data: {
            bankName: next.bankName,
            accountName: next.accountName,
            accountNumber: next.accountNumber,
            branchName: next.branchName,
            accountType: next.accountType,
            currency: next.currency,
            note: next.note,
            version: { increment: 1 },
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank account changed concurrently. Refresh and retry.",
          );
        }

        const updated = await tx.financeBankAccount.findUniqueOrThrow({
          where: { id: current.id },
          include: {
            financeControlAccount: {
              select: {
                id: true,
                code: true,
                name: true,
                class: true,
                status: true,
              },
            },
            _count: {
              select: {
                settlementBatches: true,
              },
            },
          },
        });

        await this.audit(
          tx,
          businessId,
          current.id,
          "FINANCE_BANK_ACCOUNT_UPDATED",
          actor,
          current,
          updated,
        );

        return updated;
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async setPrimary(
    businessId: string,
    bankAccountId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankAccountActor = {},
  ) {
    const expectedVersion = this.expectedVersion(expectedVersionValue);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);

        const current = await tx.financeBankAccount.findFirst({
          where: {
            id: bankAccountId,
            businessId,
          },
        });

        if (!current) {
          throw new NotFoundException("Finance bank account not found.");
        }

        if (current.status !== FinanceBankAccountStatus.ACTIVE) {
          throw new ConflictException(
            "Only an active bank account can be primary.",
          );
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Finance bank account changed concurrently. Refresh and retry.",
          );
        }

        if (current.isPrimary) {
          return this.getRequiredFromTx(tx, businessId, current.id);
        }

        await tx.financeBankAccount.updateMany({
          where: {
            businessId,
            status: FinanceBankAccountStatus.ACTIVE,
            isPrimary: true,
            id: { not: current.id },
          },
          data: {
            isPrimary: false,
            version: { increment: 1 },
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });

        const changed = await tx.financeBankAccount.updateMany({
          where: {
            id: current.id,
            businessId,
            version: expectedVersion,
          },
          data: {
            isPrimary: true,
            version: { increment: 1 },
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank account changed concurrently. Refresh and retry.",
          );
        }

        const updated = await this.getRequiredFromTx(
          tx,
          businessId,
          current.id,
        );

        await this.audit(
          tx,
          businessId,
          current.id,
          "FINANCE_BANK_ACCOUNT_SET_PRIMARY",
          actor,
          current,
          updated,
        );

        return updated;
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async deactivate(
    businessId: string,
    bankAccountId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankAccountActor = {},
  ) {
    return this.changeStatus(
      businessId,
      bankAccountId,
      expectedVersionValue,
      FinanceBankAccountStatus.INACTIVE,
      actor,
    );
  }

  async restore(
    businessId: string,
    bankAccountId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankAccountActor = {},
  ) {
    return this.changeStatus(
      businessId,
      bankAccountId,
      expectedVersionValue,
      FinanceBankAccountStatus.ACTIVE,
      actor,
    );
  }

  async archive(
    businessId: string,
    bankAccountId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankAccountActor,
  ) {
    if (!actor.reason?.trim()) {
      throw new BadRequestException("Archive reason is required.");
    }

    return this.changeStatus(
      businessId,
      bankAccountId,
      expectedVersionValue,
      FinanceBankAccountStatus.ARCHIVED,
      actor,
    );
  }

  private async changeStatus(
    businessId: string,
    bankAccountId: string,
    expectedVersionValue: unknown,
    status: FinanceBankAccountStatus,
    actor: FinanceBankAccountActor,
  ) {
    const expectedVersion = this.expectedVersion(expectedVersionValue);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);

        const current = await tx.financeBankAccount.findFirst({
          where: {
            id: bankAccountId,
            businessId,
          },
        });

        if (!current) {
          throw new NotFoundException("Finance bank account not found.");
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Finance bank account changed concurrently. Refresh and retry.",
          );
        }

        if (
          status !== FinanceBankAccountStatus.ACTIVE &&
          current.isPrimary
        ) {
          throw new ConflictException(
            "Set another active bank account as primary before deactivating or archiving this account.",
          );
        }

        if (
          status === FinanceBankAccountStatus.ARCHIVED &&
          current.status === FinanceBankAccountStatus.ACTIVE
        ) {
          throw new ConflictException(
            "Deactivate the bank account before archiving it.",
          );
        }

        const changed = await tx.financeBankAccount.updateMany({
          where: {
            id: current.id,
            businessId,
            version: expectedVersion,
          },
          data: {
            status,
            archivedAt:
              status === FinanceBankAccountStatus.ARCHIVED
                ? new Date()
                : null,
            archivedReason:
              status === FinanceBankAccountStatus.ARCHIVED
                ? actor.reason?.trim()
                : null,
            version: { increment: 1 },
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank account changed concurrently. Refresh and retry.",
          );
        }

        const updated = await this.getRequiredFromTx(
          tx,
          businessId,
          current.id,
        );

        await this.audit(
          tx,
          businessId,
          current.id,
          status === FinanceBankAccountStatus.ACTIVE
            ? "FINANCE_BANK_ACCOUNT_RESTORED"
            : status === FinanceBankAccountStatus.INACTIVE
              ? "FINANCE_BANK_ACCOUNT_DEACTIVATED"
              : "FINANCE_BANK_ACCOUNT_ARCHIVED",
          actor,
          current,
          updated,
        );

        return updated;
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  private normalizeCreate(input: FinanceBankAccountCreateInput) {
    return {
      bankName: this.requiredText(input.bankName, "Bank name", 120),
      accountName: this.requiredText(
        input.accountName,
        "Account name",
        160,
      ),
      accountNumber: this.optionalText(input.accountNumber, 100),
      branchName: this.optionalText(input.branchName, 120),
      accountType: this.accountType(input.accountType),
      currency: this.currency(input.currency),
      isPrimary:
        input.isPrimary === undefined
          ? undefined
          : this.boolean(input.isPrimary),
      note: this.optionalText(input.note, 1000),
    };
  }

  private normalizeUpdate(
    current: FinanceBankAccount,
    input: FinanceBankAccountUpdateInput,
  ) {
    return {
      bankName:
        input.bankName === undefined
          ? current.bankName
          : this.requiredText(input.bankName, "Bank name", 120),
      accountName:
        input.accountName === undefined
          ? current.accountName
          : this.requiredText(input.accountName, "Account name", 160),
      accountNumber:
        input.accountNumber === undefined
          ? current.accountNumber
          : this.optionalText(input.accountNumber, 100),
      branchName:
        input.branchName === undefined
          ? current.branchName
          : this.optionalText(input.branchName, 120),
      accountType:
        input.accountType === undefined
          ? current.accountType
          : this.accountType(input.accountType),
      currency:
        input.currency === undefined
          ? current.currency
          : this.currency(input.currency),
      note:
        input.note === undefined
          ? current.note
          : this.optionalText(input.note, 1000),
    };
  }

  private accountType(value: unknown) {
    const normalized = String(value ?? "CURRENT")
      .trim()
      .toUpperCase();

    if (
      !Object.values(FinanceBankAccountType).includes(
        normalized as FinanceBankAccountType,
      )
    ) {
      throw new BadRequestException("Unsupported bank account type.");
    }

    return normalized as FinanceBankAccountType;
  }

  private currency(value: unknown) {
    const normalized = String(value ?? "NPR")
      .trim()
      .toUpperCase();

    if (!/^[A-Z]{3}$/.test(normalized)) {
      throw new BadRequestException(
        "Currency must be a three-letter ISO code.",
      );
    }

    return normalized;
  }

  private expectedVersion(value: unknown) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException("expectedVersion is required.");
    }
    return parsed;
  }

  private boolean(value: unknown) {
    if (typeof value === "boolean") return value;
    const normalized = String(value ?? "")
      .trim()
      .toLowerCase();
    return ["1", "true", "yes", "on"].includes(normalized);
  }

  private requiredText(value: unknown, label: string, max: number) {
    const text = String(value ?? "").trim();
    if (!text) {
      throw new BadRequestException(`${label} is required.`);
    }
    return text.slice(0, max);
  }

  private optionalText(value: unknown, max: number) {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, max) : null;
  }

  private async assertBusiness(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });

    if (!business) {
      throw new NotFoundException("Business not found.");
    }
  }

  private async getBankRole(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const role = await tx.financeAccountRoleMap.findFirst({
      where: {
        businessId,
        roleKey: "BANK",
        isActive: true,
      },
      include: {
        account: {
          select: {
            id: true,
            code: true,
            name: true,
            class: true,
            status: true,
            isPostingAccount: true,
          },
        },
      },
    });

    if (
      !role ||
      role.account.status !== "ACTIVE" ||
      !role.account.isPostingAccount
    ) {
      throw new ConflictException(
        "Canonical Finance BANK control account is not ready.",
      );
    }

    return role;
  }

  private async nextCode(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.financeBankAccount.findMany({
      where: { businessId },
      select: { code: true },
    });

    let max = 0;
    for (const row of rows) {
      const match = /^BANK-(\d{6})$/.exec(row.code);
      if (!match) continue;
      max = Math.max(max, Number(match[1]));
    }

    return `BANK-${String(max + 1).padStart(6, "0")}`;
  }

  private async lockBusiness(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ lockResult: string }>>(
      Prisma.sql`
        SELECT CAST(
          pg_advisory_xact_lock(
            hashtext(${`SOFTZENO:FINANCE_BANK_ACCOUNT:${businessId}`})
          )
          AS text
        ) AS "lockResult"
      `,
    );

    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new ConflictException(
        "Unable to acquire Finance bank-account governance lock.",
      );
    }
  }

  private getRequiredFromTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    bankAccountId: string,
  ) {
    return tx.financeBankAccount.findFirstOrThrow({
      where: {
        id: bankAccountId,
        businessId,
      },
      include: {
        financeControlAccount: {
          select: {
            id: true,
            code: true,
            name: true,
            class: true,
            status: true,
          },
        },
        _count: {
          select: {
            settlementBatches: true,
          },
        },
      },
    });
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceBankAccountActor,
    before: unknown,
    after: unknown,
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_BANK_ACCOUNT",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason?.trim() || undefined,
        beforeState:
          before === null
            ? undefined
            : (JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue),
        afterState:
          after === null
            ? undefined
            : (JSON.parse(JSON.stringify(after)) as Prisma.InputJsonValue),
        metadata: {
          authority: "C-W1-F4B1",
          financeControlRole: "BANK",
          lifecycleGoverned: true,
        },
      },
    });
  }
}

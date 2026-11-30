import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceJournalStatus,
  LedgerAccountType,
  PartyLedgerIdentityType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_ACCOUNT_ROLES } from "../../finance/constants/finance-foundation.constants";
import {
  LinkPartyLedgerIdentityDto,
  PartyLedgerAuditQueryDto,
} from "../dto/party-ledger.dto";

const D = (value: unknown = 0) => new Prisma.Decimal(value as any);

const GLOBAL_LEDGER_AUDIT_ACTIONS = [
  "LEDGER_ACCOUNT_OPENED_FROM_CANONICAL_IDENTITY",
  "CUSTOMER_CREATED_FROM_LEDGER",
  "LEDGER_CUSTOMER_ACCOUNT_CREATED",
  "CUSTOMER_PROFILE_UPDATED_FROM_LEDGER",
  "VENDOR_PROFILE_UPDATED_FROM_LEDGER",
  "WORKFORCE_EMPLOYEE_PROFILE_UPDATED_FROM_LEDGER",
  "ACCOUNT_PROFILE_UPDATED",
  "CANONICAL_IDENTITY_RELINKED",
  "CANONICAL_IDENTITY_LINKED",
  "SUPPLIER_LEDGER_ACCOUNT_AUTO_OPENED_FROM_PROCUREMENT",
] as const;

export type PartyLedgerActor = {
  userId?: string;
  name?: string;
};

@Injectable()
export class PartyLedgerAuthorityService {
  readonly authorityVersion = "M10A5A-1.0.0" as const;

  constructor(private readonly prisma: PrismaService) {}

  private async outletBalanceMap(
    businessId: string,
    outletId: string,
    accountIds: string[],
  ) {
    const uniqueAccountIds = Array.from(new Set(accountIds.filter(Boolean)));
    if (uniqueAccountIds.length === 0) {
      return new Map<string, Prisma.Decimal>();
    }

    const states = await this.prisma.ledgerAccountOutletState.findMany({
      where: {
        businessId,
        outletId,
        accountId: { in: uniqueAccountIds },
      },
      select: {
        accountId: true,
        currentBalance: true,
      },
    });

    return new Map(
      states.map((state) => [state.accountId, state.currentBalance]),
    );
  }

  private async outletBalance(
    businessId: string,
    outletId: string,
    accountId: string,
  ) {
    const state = await this.prisma.ledgerAccountOutletState.findUnique({
      where: {
        businessId_outletId_accountId: {
          businessId,
          outletId,
          accountId,
        },
      },
      select: { currentBalance: true },
    });

    return state?.currentBalance ?? D(0);
  }

  async overview(businessId: string, outletId: string) {
    const [accounts, links] = await Promise.all([
      this.prisma.ledgerAccount.findMany({
        where: { businessId },
        select: {
          id: true,
          type: true,
          status: true,
          currentBalance: true,
          nextFollowUpDate: true,
        },
      }),
      this.prisma.partyLedgerIdentityLink.findMany({
        where: { businessId },
        select: { ledgerAccountId: true, identityType: true },
      }),
    ]);

    const outletBalances = await this.outletBalanceMap(
      businessId,
      outletId,
      accounts.map((row) => row.id),
    );
    const externallyLinked = new Set(
      links
        .filter((row) => row.identityType !== PartyLedgerIdentityType.OTHER_EXTERNAL)
        .map((row) => row.ledgerAccountId),
    );
    const now = new Date();
    const byType = Object.values(LedgerAccountType).reduce<Record<string, any>>(
      (result, type) => {
        const rows = accounts.filter((row) => row.type === type);
        const balance = rows.reduce(
          (sum, row) => sum.add(outletBalances.get(row.id) ?? D(0)),
          D(0),
        );
        const linkedCount = rows.filter((row) => externallyLinked.has(row.id)).length;
        result[type] = {
          accountCount: rows.length,
          activeCount: rows.filter((row) => row.status === "Active").length,
          inactiveCount: rows.filter((row) => row.status === "Inactive").length,
          blockedCount: rows.filter((row) => row.status === "Blocked").length,
          archivedCount: rows.filter((row) => row.status === "Archived").length,
          balance: balance.toFixed(2),
          canonicalIdentityLinked: linkedCount,
          canonicalIdentityUnlinked: rows.length - linkedCount,
        };
        return result;
      },
      {},
    );

    return {
      authorityVersion: this.authorityVersion,
      authorityName: "Ledger",
      canonicalPurpose:
        "Operational party subledger. Customer and Staff may be Ledger-managed without optional modules; Supplier identity remains Procurement-governed. Finance remains the canonical General Ledger.",
      totals: {
        accountCount: accounts.length,
        canonicalIdentityLinks: externallyLinked.size,
        overdueFollowUps: accounts.filter(
          (row) => row.nextFollowUpDate && row.nextFollowUpDate < now,
        ).length,
      },
      byType,
      identityPolicy: {
        customerMaster: "Customer core record or Ledger-managed profile",
        supplierMaster: "InventorySupplier + ProcurementVendorProfile",
        staffMaster: "Ledger-managed profile or WorkforceEmployee when linked",
        automaticHeuristicLinking: false,
        historicalLedgerRewrite: false,
      },
    };
  }

  async reconciliation(businessId: string, outletId: string) {
    const [
      customerAccounts,
      supplierAccounts,
      roleMaps,
      links,
      customerAdvanceEntries,
      supplierAdvanceEntries,
    ] = await Promise.all([
      this.prisma.ledgerAccount.findMany({
        where: { businessId, type: LedgerAccountType.Customer },
        select: { id: true, currentBalance: true, status: true },
      }),
      this.prisma.ledgerAccount.findMany({
        where: { businessId, type: LedgerAccountType.Supplier },
        select: { id: true, currentBalance: true, status: true },
      }),
      this.prisma.financeAccountRoleMap.findMany({
        where: {
          businessId,
          isActive: true,
          roleKey: {
            in: [
              FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
              FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
              FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
              FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
            ],
          },
        },
        select: { roleKey: true, accountId: true },
      }),
      this.prisma.partyLedgerIdentityLink.findMany({
        where: {
          businessId,
          identityType: {
            in: [
              PartyLedgerIdentityType.CUSTOMER,
              PartyLedgerIdentityType.SUPPLIER,
            ],
          },
        },
        select: { ledgerAccountId: true, identityType: true },
      }),
      this.prisma.ledgerEntry.findMany({
        where: {
          businessId,
          outletId,
          account: { type: LedgerAccountType.Customer },
          direction: "Credit",
          kind: "ManualAdjustment",
          description: "Customer advance received",
          isVoided: false,
        },
        select: {
          creditAmount: true,
          allocationsAsSource: {
            where: { outletId },
            select: {
              amount: true,
              targetEntry: { select: { isVoided: true } },
            },
          },
        },
      }),
      this.prisma.ledgerEntry.findMany({
        where: {
          businessId,
          outletId,
          account: { type: LedgerAccountType.Supplier },
          direction: "Credit",
          kind: "ManualAdjustment",
          description: "Supplier advance paid",
          isVoided: false,
        },
        select: {
          creditAmount: true,
          allocationsAsSource: {
            where: { outletId },
            select: {
              amount: true,
              targetEntry: { select: { isVoided: true } },
            },
          },
        },
      }),
    ]);

    const outletBalances = await this.outletBalanceMap(
      businessId,
      outletId,
      [
        ...customerAccounts.map((row) => row.id),
        ...supplierAccounts.map((row) => row.id),
      ],
    );
    const customerTotal = customerAccounts.reduce(
      (sum, row) => sum.add(outletBalances.get(row.id) ?? D(0)),
      D(0),
    );
    const supplierNetPosition = supplierAccounts.reduce(
      (sum, row) => sum.add(outletBalances.get(row.id) ?? D(0)),
      D(0),
    );

    const customerAdvanceTotal = customerAdvanceEntries.reduce(
      (sum, entry) => {
        const allocated = entry.allocationsAsSource.reduce(
          (allocationSum, allocation) =>
            allocation.targetEntry?.isVoided
              ? allocationSum
              : allocationSum.add(allocation.amount),
          D(0),
        );
        const remaining = D(entry.creditAmount).sub(allocated);
        return remaining.greaterThan(0) ? sum.add(remaining) : sum;
      },
      D(0),
    );

    const supplierAdvanceTotal = supplierAdvanceEntries.reduce(
      (sum, entry) => {
        const allocated = entry.allocationsAsSource.reduce(
          (allocationSum, allocation) =>
            allocation.targetEntry?.isVoided
              ? allocationSum
              : allocationSum.add(allocation.amount),
          D(0),
        );
        const remaining = D(entry.creditAmount).sub(allocated);
        return remaining.greaterThan(0) ? sum.add(remaining) : sum;
      },
      D(0),
    );

    const customerReceivableExposure =
      customerTotal.add(customerAdvanceTotal);
    const supplierPayableExposure =
      supplierNetPosition.add(supplierAdvanceTotal);

    const arAccountId = roleMaps.find(
      (row) =>
        row.roleKey ===
        FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
    )?.accountId;

    const apAccountId = roleMaps.find(
      (row) =>
        row.roleKey ===
        FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
    )?.accountId;

    const customerAdvanceAccountId = roleMaps.find(
      (row) =>
        row.roleKey === FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
    )?.accountId;

    const supplierAdvanceAccountId = roleMaps.find(
      (row) =>
        row.roleKey === FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
    )?.accountId;

    const [
      financeAr,
      financeAp,
      financeCustomerAdvances,
      financeSupplierAdvances,
    ] = await Promise.all([
      arAccountId
        ? this.financeControlBalance(
            businessId,
            outletId,
            arAccountId,
            "DEBIT",
          )
        : Promise.resolve<Prisma.Decimal | null>(null),
      apAccountId
        ? this.financeControlBalance(
            businessId,
            outletId,
            apAccountId,
            "CREDIT",
          )
        : Promise.resolve<Prisma.Decimal | null>(null),
      customerAdvanceAccountId
        ? this.financeControlBalance(
            businessId,
            outletId,
            customerAdvanceAccountId,
            "CREDIT",
          )
        : Promise.resolve<Prisma.Decimal | null>(null),
      supplierAdvanceAccountId
        ? this.financeControlBalance(
            businessId,
            outletId,
            supplierAdvanceAccountId,
            "DEBIT",
          )
        : Promise.resolve<Prisma.Decimal | null>(null),
    ]);

    const arDifference =
      financeAr === null
        ? null
        : customerReceivableExposure.sub(financeAr);

    const apDifference =
      financeAp === null
        ? null
        : supplierPayableExposure.sub(financeAp);

    const customerAdvanceDifference =
      financeCustomerAdvances === null
        ? null
        : customerAdvanceTotal.sub(financeCustomerAdvances);

    const supplierAdvanceDifference =
      financeSupplierAdvances === null
        ? null
        : supplierAdvanceTotal.sub(financeSupplierAdvances);

    const linkedCustomerIds = new Set(
      links
        .filter(
          (row) =>
            row.identityType === PartyLedgerIdentityType.CUSTOMER,
        )
        .map((row) => row.ledgerAccountId),
    );

    const linkedSupplierIds = new Set(
      links
        .filter(
          (row) =>
            row.identityType === PartyLedgerIdentityType.SUPPLIER,
        )
        .map((row) => row.ledgerAccountId),
    );

    const blockers: string[] = [];

    if (!arAccountId) {
      blockers.push("Finance AR Control role mapping is missing.");
    }
    if (!apAccountId) {
      blockers.push("Finance AP Control role mapping is missing.");
    }
    if (!customerAdvanceAccountId) {
      blockers.push(
        "Finance Customer Advances role mapping is missing.",
      );
    }

    /*
     * Supplier Advances is provisioned on first use for existing Finance
     * businesses. It is therefore required only once an unallocated Supplier
     * advance actually exists.
     */
    if (
      supplierAdvanceTotal.greaterThan(D("0.005")) &&
      !supplierAdvanceAccountId
    ) {
      blockers.push(
        "Finance Supplier Advances role mapping is missing while unallocated Supplier advances exist.",
      );
    }

    if (arDifference && !arDifference.abs().lessThan(D("0.005"))) {
      blockers.push(
        `Customer Ledger differs from Finance AR Control by ${arDifference.toFixed(2)}.`,
      );
    }

    if (apDifference && !apDifference.abs().lessThan(D("0.005"))) {
      blockers.push(
        `Supplier payable exposure differs from Finance AP Control by ${apDifference.toFixed(2)}.`,
      );
    }

    if (
      customerAdvanceDifference &&
      !customerAdvanceDifference.abs().lessThan(D("0.005"))
    ) {
      blockers.push(
        `Customer advance subledger differs from Finance Customer Advances by ${customerAdvanceDifference.toFixed(2)}.`,
      );
    }

    if (
      supplierAdvanceDifference &&
      !supplierAdvanceDifference.abs().lessThan(D("0.005"))
    ) {
      blockers.push(
        `Supplier advance subledger differs from Finance Supplier Advances by ${supplierAdvanceDifference.toFixed(2)}.`,
      );
    }

    return {
      authorityVersion: this.authorityVersion,
      generatedAt: new Date().toISOString(),
      status:
        blockers.length === 0
          ? "RECONCILED"
          : "REQUIRES_ACTION",
      customerReceivables: {
        netPartyPosition: customerTotal.toFixed(2),
        unallocatedCustomerAdvances:
          customerAdvanceTotal.toFixed(2),
        partyLedgerTotal:
          customerReceivableExposure.toFixed(2),
        financeControlTotal:
          financeAr?.toFixed(2) ?? null,
        difference:
          arDifference?.toFixed(2) ?? null,
        accountCount: customerAccounts.length,
        linkedCanonicalIdentities:
          linkedCustomerIds.size,
        unlinkedCanonicalIdentities:
          customerAccounts.filter(
            (row) => !linkedCustomerIds.has(row.id),
          ).length,
      },
      customerAdvances: {
        partyLedgerUnallocatedTotal:
          customerAdvanceTotal.toFixed(2),
        financeControlTotal:
          financeCustomerAdvances?.toFixed(2) ?? null,
        difference:
          customerAdvanceDifference?.toFixed(2) ?? null,
        invariant:
          "Unallocated customer advances must equal the Finance Customer Advances liability control account.",
      },
      supplierPayables: {
        netPartyPosition:
          supplierNetPosition.toFixed(2),
        unallocatedSupplierAdvances:
          supplierAdvanceTotal.toFixed(2),
        partyLedgerTotal:
          supplierPayableExposure.toFixed(2),
        financeControlTotal:
          financeAp?.toFixed(2) ?? null,
        difference:
          apDifference?.toFixed(2) ?? null,
        accountCount: supplierAccounts.length,
        linkedCanonicalIdentities:
          linkedSupplierIds.size,
        unlinkedCanonicalIdentities:
          supplierAccounts.filter(
            (row) => !linkedSupplierIds.has(row.id),
          ).length,
      },
      supplierAdvances: {
        partyLedgerUnallocatedTotal:
          supplierAdvanceTotal.toFixed(2),
        financeControlTotal:
          financeSupplierAdvances?.toFixed(2) ?? null,
        difference:
          supplierAdvanceDifference?.toFixed(2) ?? null,
        invariant:
          "Unallocated supplier advances must equal the Finance Supplier Advances current-asset control account.",
      },
      blockers,
      invariant:
        "Customer receivable exposure must equal Finance AR Control; unallocated Customer advances must equal Finance Customer Advances; Supplier payable exposure must equal Finance AP Control; unallocated Supplier advances must equal Finance Supplier Advances.",
    };
  }

  async identity(businessId: string, ledgerAccountId: string, outletId?: string | null) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const link = await this.prisma.partyLedgerIdentityLink.findUnique({
      where: { ledgerAccountId: account.id },
    });
    const currentBalance = outletId
      ? await this.outletBalance(businessId, outletId, account.id)
      : account.currentBalance;
    return {
      account: this.accountSummary(account, currentBalance),
      link,
      canonicalIdentity: link
        ? await this.loadCanonicalIdentity(
            businessId,
            link.identityType,
            link.sourceEntityId,
          )
        : null,
    };
  }

  async identityCandidates(businessId: string, ledgerAccountId: string, outletId?: string | null) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const currentBalance = outletId
      ? await this.outletBalance(businessId, outletId, account.id)
      : account.currentBalance;
    if (account.type === LedgerAccountType.Customer) {
      const customers = await this.prisma.customer.findMany({
        where: { businessId },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: 500,
        select: {
          id: true,
          customerNumber: true,
          displayName: true,
          normalizedName: true,
          phone: true,
          email: true,
          panOrVat: true,
          address: true,
          status: true,
          mergedIntoCustomerId: true,
        },
      });
      return {
        account: this.accountSummary(account, currentBalance),
        identityType: PartyLedgerIdentityType.CUSTOMER,
        candidates: customers
          .map((row) => ({ ...row, matchScore: this.customerScore(account, row) }))
          .filter((row) => row.matchScore > 0)
          .sort((a, b) => b.matchScore - a.matchScore)
          .slice(0, 30),
        automaticLinkingPerformed: false,
      };
    }

    if (account.type === LedgerAccountType.Supplier) {
      const suppliers = await this.prisma.inventorySupplier.findMany({
        where: { businessId },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: 500,
        include: {
          procurementProfile: {
            select: {
              vendorCode: true,
              taxRegistrationNumber: true,
              contactPerson: true,
              paymentTermDays: true,
              creditLimit: true,
              status: true,
              version: true,
            },
          },
        },
      });
      return {
        account: this.accountSummary(account, currentBalance),
        identityType: PartyLedgerIdentityType.SUPPLIER,
        candidates: suppliers
          .map((row) => ({ ...row, matchScore: this.supplierScore(account, row) }))
          .filter((row) => row.matchScore > 0)
          .sort((a, b) => b.matchScore - a.matchScore)
          .slice(0, 30),
        automaticLinkingPerformed: false,
      };
    }

    if (account.type === LedgerAccountType.Staff) {
      const employees = await this.prisma.workforceEmployee.findMany({
        where: { businessId },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: 500,
        select: {
          id: true,
          employeeNumber: true,
          fullName: true,
          phone: true,
          email: true,
          statutoryPan: true,
          department: true,
          designation: true,
          status: true,
          version: true,
          updatedAt: true,
        },
      });
      return {
        account: this.accountSummary(account, currentBalance),
        identityType: PartyLedgerIdentityType.WORKFORCE_EMPLOYEE,
        candidates: employees
          .map((row) => ({ ...row, matchScore: this.staffScore(account, row) }))
          .filter((row) => row.matchScore > 0)
          .sort((a, b) => b.matchScore - a.matchScore)
          .slice(0, 30),
        automaticLinkingPerformed: false,
      };
    }

    return {
      account: this.accountSummary(account, currentBalance),
      identityType: null,
      candidates: [],
      automaticLinkingPerformed: false,
      message:
        "Canonical identity resolution is available for Customer, Supplier, and Staff accounts.",
    };
  }

  async linkIdentity(
    businessId: string,
    ledgerAccountId: string,
    dto: LinkPartyLedgerIdentityDto,
    actor: PartyLedgerActor,
  ) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const identityType = this.identityType(dto.identityType);
    const sourceEntityId = this.clean(dto.sourceEntityId);
    const reason = this.clean(dto.reason);
    if (!sourceEntityId) throw new BadRequestException("sourceEntityId is required.");
    if (reason.length < 5) {
      throw new BadRequestException(
        "Canonical identity link requires an audit reason of at least 5 characters.",
      );
    }
    this.assertCompatible(account.type, identityType);

    const canonicalIdentity = await this.loadCanonicalIdentity(
      businessId,
      identityType,
      sourceEntityId,
    );
    if (!canonicalIdentity) {
      throw new NotFoundException("Canonical party identity was not found in this business.");
    }

    const existing = await this.prisma.partyLedgerIdentityLink.findUnique({
      where: { ledgerAccountId: account.id },
    });
    if (
      existing &&
      existing.identityType === identityType &&
      existing.sourceEntityId === sourceEntityId
    ) {
      return this.identity(businessId, account.id);
    }

    const used = await this.prisma.partyLedgerIdentityLink.findFirst({
      where: {
        businessId,
        identityType,
        sourceEntityId,
        NOT: { ledgerAccountId: account.id },
      },
      select: { ledgerAccountId: true },
    });
    if (used) {
      throw new ConflictException(
        "This canonical party identity is already linked to another Party Ledger account.",
      );
    }

    const expectedVersion = this.optionalVersion(dto.expectedVersion);
    if (existing && expectedVersion !== existing.version) {
      throw new ConflictException(
        "Party identity link changed. Refresh and retry with the current version.",
      );
    }

    await this.prisma.$transaction(async (tx) => {
      if (existing) {
        const updated = await tx.partyLedgerIdentityLink.updateMany({
          where: { id: existing.id, version: existing.version },
          data: {
            identityType,
            sourceEntityId,
            sourceRevision: existing.sourceRevision + 1,
            linkedByUserId: actor.userId,
            linkedByName: actor.name,
            linkReason: reason,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException(
            "Party identity link changed during update. Refresh and retry.",
          );
        }
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            ledgerAccountId: account.id,
            action: "CANONICAL_IDENTITY_RELINKED",
            actorUserId: actor.userId,
            actorName: actor.name,
            reason,
            beforeState: {
              identityType: existing.identityType,
              sourceEntityId: existing.sourceEntityId,
              version: existing.version,
            } as Prisma.InputJsonValue,
            afterState: {
              identityType,
              sourceEntityId,
              canonicalIdentity,
            } as Prisma.InputJsonValue,
          },
        });
      } else {
        const created = await tx.partyLedgerIdentityLink.create({
          data: {
            businessId,
            ledgerAccountId: account.id,
            identityType,
            sourceEntityId,
            linkedByUserId: actor.userId,
            linkedByName: actor.name,
            linkReason: reason,
          },
        });
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            ledgerAccountId: account.id,
            action: "CANONICAL_IDENTITY_LINKED",
            actorUserId: actor.userId,
            actorName: actor.name,
            reason,
            afterState: {
              identityType,
              sourceEntityId,
              canonicalIdentity,
              version: created.version,
            } as Prisma.InputJsonValue,
          },
        });
      }
    });

    return this.identity(businessId, account.id);
  }

  async audit(businessId: string, outletId: string, query: PartyLedgerAuditQueryDto) {
    const take = Math.min(
      Math.max(Number.parseInt(String(query.take ?? "100"), 10) || 100, 1),
      500,
    );
    return this.prisma.partyLedgerAuditEvent.findMany({
      where: {
        businessId,
        ledgerAccountId: this.clean(query.accountId) || undefined,
        action: this.clean(query.action) || undefined,
        OR: [
          { outletId },
          {
            outletId: null,
            action: { in: [...GLOBAL_LEDGER_AUDIT_ACTIONS] },
          },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
    });
  }

  private async financeControlBalance(
    businessId: string,
    outletId: string,
    accountId: string,
    normalSide: "DEBIT" | "CREDIT",
  ) {
    const aggregate = await this.prisma.financeJournalLine.aggregate({
      where: {
        accountId,
        journal: {
          businessId,
          status: {
            in: [FinanceJournalStatus.POSTED, FinanceJournalStatus.REVERSED],
          },
          accountingEvent: {
            is: {
              outletId,
            },
          },
        },
      },
      _sum: { debitAmount: true, creditAmount: true },
    });
    const debit = D(aggregate._sum.debitAmount ?? 0);
    const credit = D(aggregate._sum.creditAmount ?? 0);
    return normalSide === "DEBIT" ? debit.sub(credit) : credit.sub(debit);
  }

  private async requireAccount(businessId: string, id: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id, businessId },
    });
    if (!account) throw new NotFoundException("Party Ledger account not found.");
    return account;
  }

  private async loadCanonicalIdentity(
    businessId: string,
    identityType: PartyLedgerIdentityType,
    sourceEntityId: string,
  ): Promise<Record<string, unknown> | null> {
    if (identityType === PartyLedgerIdentityType.CUSTOMER) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: sourceEntityId, businessId },
        select: {
          id: true,
          customerNumber: true,
          displayName: true,
          phone: true,
          email: true,
          panOrVat: true,
          address: true,
          status: true,
          mergedIntoCustomerId: true,
          updatedAt: true,
        },
      });
      return customer
        ? {
            authority: "Customer",
            id: customer.id,
            customerNumber: customer.customerNumber,
            displayName: customer.displayName,
            phone: customer.phone,
            email: customer.email,
            panOrVat: customer.panOrVat,
            address: customer.address,
            status: customer.status,
            mergedIntoCustomerId: customer.mergedIntoCustomerId,
            updatedAt: customer.updatedAt.toISOString(),
          }
        : null;
    }
    if (identityType === PartyLedgerIdentityType.SUPPLIER) {
      const supplier = await this.prisma.inventorySupplier.findFirst({
        where: { id: sourceEntityId, businessId },
        include: {
          procurementProfile: {
            select: {
              vendorCode: true,
              category: true,
              taxRegistrationNumber: true,
              contactPerson: true,
              paymentTermDays: true,
              creditLimit: true,
              leadTimeDays: true,
              status: true,
              version: true,
              updatedAt: true,
            },
          },
        },
      });
      return supplier
        ? {
            authority: "InventorySupplier+ProcurementVendorProfile",
            id: supplier.id,
            name: supplier.name,
            phone: supplier.phone,
            email: supplier.email,
            address: supplier.address,
            note: supplier.note,
            isActive: supplier.isActive,
            vendorProfile: supplier.procurementProfile
              ? {
                  vendorCode: supplier.procurementProfile.vendorCode,
                  category: supplier.procurementProfile.category,
                  taxRegistrationNumber:
                    supplier.procurementProfile.taxRegistrationNumber,
                  contactPerson: supplier.procurementProfile.contactPerson,
                  paymentTermDays: supplier.procurementProfile.paymentTermDays,
                  creditLimit:
                    supplier.procurementProfile.creditLimit.toFixed(2),
                  leadTimeDays: supplier.procurementProfile.leadTimeDays,
                  status: supplier.procurementProfile.status,
                  version: supplier.procurementProfile.version,
                  updatedAt:
                    supplier.procurementProfile.updatedAt.toISOString(),
                }
              : null,
          }
        : null;
    }
    if (identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE) {
      const employee = await this.prisma.workforceEmployee.findFirst({
        where: { id: sourceEntityId, businessId },
        select: {
          id: true,
          employeeNumber: true,
          fullName: true,
          phone: true,
          email: true,
          statutoryPan: true,
          department: true,
          designation: true,
          status: true,
          version: true,
          updatedAt: true,
        },
      });
      return employee
        ? {
            authority: "WorkforceEmployee",
            id: employee.id,
            employeeNumber: employee.employeeNumber,
            fullName: employee.fullName,
            phone: employee.phone,
            email: employee.email,
            statutoryPan: employee.statutoryPan,
            department: employee.department,
            designation: employee.designation,
            status: employee.status,
            version: employee.version,
            updatedAt: employee.updatedAt.toISOString(),
          }
        : null;
    }
    if (identityType === PartyLedgerIdentityType.OTHER_EXTERNAL) {
      const ledgerNative = await this.prisma.ledgerAccount.findFirst({
        where: { id: sourceEntityId, businessId },
        select: {
          id: true,
          code: true,
          type: true,
          name: true,
          phone: true,
          email: true,
          panOrVat: true,
          address: true,
          status: true,
          version: true,
          updatedAt: true,
        },
      });
      return ledgerNative
        ? {
            authority: "LedgerAccount",
            ledgerNative: true,
            ...ledgerNative,
            updatedAt: ledgerNative.updatedAt.toISOString(),
          }
        : null;
    }
    return null;
  }

  private assertCompatible(
    accountType: LedgerAccountType,
    identityType: PartyLedgerIdentityType,
  ) {
    if (
      accountType === LedgerAccountType.Customer &&
      identityType === PartyLedgerIdentityType.CUSTOMER
    ) {
      return;
    }
    if (
      accountType === LedgerAccountType.Supplier &&
      identityType === PartyLedgerIdentityType.SUPPLIER
    ) {
      return;
    }
    if (
      accountType === LedgerAccountType.Staff &&
      identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE
    ) {
      return;
    }
    throw new BadRequestException(
      "Canonical identity links must preserve account authority: Customer -> Customer, Supplier -> Supplier, Staff -> Workforce Employee.",
    );
  }

  private identityType(value: unknown) {
    const normalized = this.clean(value).toUpperCase();
    if (normalized === "CUSTOMER") return PartyLedgerIdentityType.CUSTOMER;
    if (normalized === "SUPPLIER") return PartyLedgerIdentityType.SUPPLIER;
    if (normalized === "WORKFORCE_EMPLOYEE") {
      return PartyLedgerIdentityType.WORKFORCE_EMPLOYEE;
    }
    throw new BadRequestException(
      "identityType must be CUSTOMER, SUPPLIER, or WORKFORCE_EMPLOYEE.",
    );
  }

  private optionalVersion(value: unknown) {
    if (value === undefined || value === null || String(value).trim() === "") {
      return undefined;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException("expectedVersion must be a positive integer.");
    }
    return parsed;
  }

  private customerScore(account: any, customer: any) {
    let score = 0;
    if (
      this.normal(account.panOrVat) &&
      this.normal(account.panOrVat) === this.normal(customer.panOrVat)
    ) score += 100;
    if (
      this.phone(account.phone) &&
      this.phone(account.phone) === this.phone(customer.phone)
    ) score += 60;
    if (
      this.normal(account.email) &&
      this.normal(account.email) === this.normal(customer.email)
    ) score += 40;
    if (
      this.normal(account.name) &&
      this.normal(account.name) ===
        this.normal(customer.displayName || customer.normalizedName)
    ) score += 30;
    return score;
  }

  private supplierScore(account: any, supplier: any) {
    let score = 0;
    const tax = supplier.procurementProfile?.taxRegistrationNumber;
    if (
      this.normal(account.panOrVat) &&
      this.normal(account.panOrVat) === this.normal(tax)
    ) score += 100;
    if (
      this.phone(account.phone) &&
      this.phone(account.phone) === this.phone(supplier.phone)
    ) score += 60;
    if (
      this.normal(account.email) &&
      this.normal(account.email) === this.normal(supplier.email)
    ) score += 40;
    if (
      this.normal(account.name) &&
      this.normal(account.name) === this.normal(supplier.name)
    ) score += 30;
    return score;
  }

  private staffScore(account: any, employee: any) {
    let score = 0;
    if (
      this.normal(account.panOrVat) &&
      this.normal(account.panOrVat) === this.normal(employee.statutoryPan)
    ) score += 100;
    if (
      this.phone(account.phone) &&
      this.phone(account.phone) === this.phone(employee.phone)
    ) score += 60;
    if (
      this.normal(account.email) &&
      this.normal(account.email) === this.normal(employee.email)
    ) score += 40;
    if (
      this.normal(account.name) &&
      this.normal(account.name) === this.normal(employee.fullName)
    ) score += 30;
    return score;
  }

  private accountSummary(
    account: any,
    currentBalance: unknown = account.currentBalance,
  ) {
    return {
      id: account.id,
      code: account.code,
      type: account.type,
      status: account.status,
      name: account.name,
      phone: account.phone,
      email: account.email,
      panOrVat: account.panOrVat,
      address: account.address,
      currentBalance: D(currentBalance).toFixed(2),
    };
  }

  private clean(value: unknown) {
    return String(value ?? "").trim();
  }

  private normal(value: unknown) {
    return this.clean(value).toLowerCase().replace(/\s+/g, " ");
  }

  private phone(value: unknown) {
    return this.clean(value).replace(/[^0-9+]/g, "");
  }
}

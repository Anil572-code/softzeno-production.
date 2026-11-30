import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import {
  CustomerReceivablePartyKind,
  LedgerAccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerEntryKind,
  LedgerSourceType,
  LedgerTaxRegistrationType,
  PartyLedgerIdentityType,
  ProcurementFinanceHandoffStatus,
  ProcurementSupplierBillStatus,
  Prisma,
} from "@prisma/client";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import {
  SYSTEM_NEPAL_FISCAL_AUTHORITY_TIMEZONE,
  resolveFiscalYearForDate,
  zonedDateKey,
} from "../../../common/utils/fiscal-year.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { financialCurrencyNumber } from "../../../common/utils/financial-money-authority.util";
import {
  LedgerIdentityDirectoryQueryDto,
  OpenProfessionalLedgerAccountDto,
  ProfessionalLedgerActivityQueryDto,
  ProfessionalLedgerIdentityType,
  ProfessionalLedgerOpenItemsQueryDto,
  ProfessionalLedgerPayablesQueryDto,
  ProfessionalLedgerStatementQueryDto,
  UpdateProfessionalLedgerProfileDto,
} from "../dto/professional-ledger.dto";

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

type LedgerActor = {
  userId?: string;
  name?: string;
};

@Injectable()
export class ProfessionalLedgerService {
  readonly authorityVersion = "M10A7-1.0.0" as const;

  constructor(private readonly prisma: PrismaService) {}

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

  async identityDirectory(
    businessId: string,
    query: LedgerIdentityDirectoryQueryDto,
  ) {
    const identityType = this.identityType(query.type);
    const search = this.clean(query.search);
    const includeLinked =
      String(query.includeLinked ?? "false").toLowerCase() === "true";

    const linked = await this.prisma.partyLedgerIdentityLink.findMany({
      where: { businessId, identityType },
      select: { sourceEntityId: true, ledgerAccountId: true },
    });
    const linkedMap = new Map(
      linked.map((row) => [row.sourceEntityId, row.ledgerAccountId]),
    );

    if (identityType === PartyLedgerIdentityType.CUSTOMER) {
      const rows = await this.prisma.customer.findMany({
        where: {
          businessId,
          status: { not: "MERGED" },
          ...(search
            ? {
                OR: [
                  { displayName: { contains: search, mode: "insensitive" } },
                  { phone: { contains: search, mode: "insensitive" } },
                  { email: { contains: search, mode: "insensitive" } },
                  { panOrVat: { contains: search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        orderBy: [{ status: "asc" }, { displayName: "asc" }],
        take: 60,
      });

      return {
        authorityVersion: this.authorityVersion,
        identityType: "CUSTOMER",
        canonicalAuthority: "Customer",
        automaticAccountCreation: false,
        items: rows
          .map((row) => ({
            id: row.id,
            code: `CUS-${String(row.customerNumber).padStart(6, "0")}`,
            name: row.displayName,
            phone: row.phone,
            email: row.email,
            panOrVat: row.panOrVat,
            address: row.address,
            status: row.status,
            canonicalVersion: row.updatedAt.toISOString(),
            linkedLedgerAccountId: linkedMap.get(row.id) ?? null,
          }))
          .filter((row) => includeLinked || !row.linkedLedgerAccountId),
      };
    }

    if (identityType === PartyLedgerIdentityType.SUPPLIER) {
      const rows = await this.prisma.inventorySupplier.findMany({
        where: {
          businessId,
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { phone: { contains: search, mode: "insensitive" } },
                  { email: { contains: search, mode: "insensitive" } },
                  {
                    procurementProfile: {
                      is: {
                        OR: [
                          {
                            vendorCode: {
                              contains: search,
                              mode: "insensitive",
                            },
                          },
                          {
                            taxRegistrationNumber: {
                              contains: search,
                              mode: "insensitive",
                            },
                          },
                        ],
                      },
                    },
                  },
                ],
              }
            : {}),
        },
        include: { procurementProfile: true },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        take: 60,
      });

      return {
        authorityVersion: this.authorityVersion,
        identityType: "SUPPLIER",
        canonicalAuthority: "InventorySupplier + ProcurementVendorProfile",
        automaticAccountCreation: false,
        items: rows
          .map((row) => ({
            id: row.id,
            code: row.procurementProfile?.vendorCode ?? `SUP-${row.id.slice(-6)}`,
            name: row.name,
            phone: row.phone,
            email: row.email,
            panOrVat: row.procurementProfile?.taxRegistrationNumber ?? null,
            address: row.address,
            status:
              row.procurementProfile?.status ??
              (row.isActive ? "ACTIVE" : "INACTIVE"),
            paymentTermDays: row.procurementProfile?.paymentTermDays ?? 0,
            creditLimit:
              row.procurementProfile?.creditLimit?.toFixed(2) ?? "0.00",
            canonicalVersion: row.procurementProfile?.version ?? null,
            vendorProfileId: row.procurementProfile?.id ?? null,
            linkedLedgerAccountId: linkedMap.get(row.id) ?? null,
          }))
          .filter((row) => includeLinked || !row.linkedLedgerAccountId),
      };
    }

    const rows = await this.prisma.workforceEmployee.findMany({
      where: {
        businessId,
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: "insensitive" } },
                { employeeNumber: { contains: search, mode: "insensitive" } },
                { phone: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
                { statutoryPan: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ status: "asc" }, { fullName: "asc" }],
      take: 60,
    });

    return {
      authorityVersion: this.authorityVersion,
      identityType: "WORKFORCE_EMPLOYEE",
      canonicalAuthority: "WorkforceEmployee",
      automaticAccountCreation: false,
      items: rows
        .map((row) => ({
          id: row.id,
          code: row.employeeNumber,
          name: row.fullName,
          phone: row.phone,
          email: row.email,
          panOrVat: row.statutoryPan,
          address: null,
          status: row.status,
          department: row.department,
          designation: row.designation,
          canonicalVersion: row.version,
          linkedLedgerAccountId: linkedMap.get(row.id) ?? null,
        }))
        .filter((row) => includeLinked || !row.linkedLedgerAccountId),
    };
  }

  async openAccount(
    businessId: string,
    dto: OpenProfessionalLedgerAccountDto,
    actor: LedgerActor,
  ) {
    const mode = this.clean(dto.mode).toUpperCase() || "EXISTING";
    if (mode === "NEW") {
      return this.createLedgerManagedAccount(businessId, dto, actor);
    }
    if (mode !== "EXISTING") {
      throw new BadRequestException("Account opening mode must be NEW or EXISTING.");
    }

    const identityType = this.identityType(dto.identityType);
    if (identityType === PartyLedgerIdentityType.SUPPLIER) {
      throw new BadRequestException(
        "Supplier accounts must be opened from Procurement supplier onboarding. Ledger cannot create or provision Supplier accounts.",
      );
    }
    const sourceEntityId = this.required(dto.sourceEntityId, "Canonical identity");
    const reason = this.reason(dto.reason);
    const canonical = await this.loadCanonicalIdentity(
      businessId,
      identityType,
      sourceEntityId,
    );
    if (!canonical) {
      throw new NotFoundException("Canonical identity was not found.");
    }

    const existingLink = await this.prisma.partyLedgerIdentityLink.findFirst({
      where: { businessId, identityType, sourceEntityId },
      select: { ledgerAccountId: true },
    });
    if (existingLink) {
      throw new ConflictException(
        "This canonical identity already has a Ledger account.",
      );
    }

    const accountType = this.accountType(identityType);
    const taxRegistrationType = this.taxRegistrationType(
      dto.taxRegistrationType,
      identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE,
    );
    const customerReceivablePartyKind =
      accountType === LedgerAccountType.Customer
        ? this.customerReceivablePartyKind(
            dto.customerReceivablePartyKind,
          )
        : null;
    if (
      customerReceivablePartyKind ===
        CustomerReceivablePartyKind.COMPANY &&
      (taxRegistrationType === LedgerTaxRegistrationType.NONE ||
        !this.clean(canonical.panOrVat))
    ) {
      throw new BadRequestException(
        "Company credit accounts require PAN/VAT registration on the linked Customer identity.",
      );
    }
    const creditLimit = this.money(dto.creditLimit ?? canonical.creditLimit ?? 0);
    const creditDays = this.nonNegativeInt(
      dto.creditDays ?? canonical.paymentTermDays ?? 0,
      "Credit / payment days",
    );
    const code = await this.uniqueAccountCode(
      businessId,
      accountType,
      String(canonical.code ?? sourceEntityId),
    );
    const canonicalStatus = this.canonicalLedgerStatus(canonical.status);

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.ledgerAccount.create({
        data: {
          businessId,
          type: accountType,
          status: canonicalStatus,
          customerReceivablePartyKind,
          code,
          name: String(canonical.name),
          phone: this.nullable(canonical.phone),
          email: this.nullable(canonical.email),
          panOrVat: this.nullable(canonical.panOrVat),
          taxRegistrationType,
          address: this.nullable(canonical.address),
          contactPerson: this.nullable(canonical.contactPerson),
          creditLimit: D(creditLimit),
          creditDays,
          openingBalance: D(0),
          currentBalance: D(0),
          notes: this.nullable(dto.notes),
          createdById: actor.userId,
          createdByName: actor.name,
        },
      });

      const link = await tx.partyLedgerIdentityLink.create({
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
          action: "LEDGER_ACCOUNT_OPENED_FROM_CANONICAL_IDENTITY",
          actorUserId: actor.userId,
          actorName: actor.name,
          reason,
          afterState: {
            account: this.accountJson(account),
            identityType,
            sourceEntityId,
            canonicalAuthority: canonical.authority,
            linkVersion: link.version,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        authorityVersion: this.authorityVersion,
        account: this.serializeAccount(account),
        link,
        canonicalIdentity: canonical,
        financialMutationAllowedFromAccounts: false,
      };
    });
  }

  private async createLedgerManagedAccount(
    businessId: string,
    dto: OpenProfessionalLedgerAccountDto,
    actor: LedgerActor,
  ) {
    const accountType = this.openAccountType(dto.accountType);
    const reason = this.reason(dto.reason);
    const name = this.required(dto.name, "Account name");
    const phone = this.nullable(dto.phone);
    const email = this.email(dto.email);
    const panOrVat = this.upperNullable(dto.panOrVat);
    const address = this.nullable(dto.address);
    const contactPerson = this.nullable(dto.contactPerson);
    const isStaff = accountType === LedgerAccountType.Staff;
    const taxRegistrationType = this.taxRegistrationType(
      dto.taxRegistrationType,
      isStaff,
    );
    const customerReceivablePartyKind =
      accountType === LedgerAccountType.Customer
        ? this.customerReceivablePartyKind(
            dto.customerReceivablePartyKind,
          )
        : null;
    if (
      customerReceivablePartyKind ===
        CustomerReceivablePartyKind.COMPANY &&
      taxRegistrationType === LedgerTaxRegistrationType.NONE
    ) {
      throw new BadRequestException(
        "Company credit accounts require PAN or VAT registration.",
      );
    }
    if (taxRegistrationType !== LedgerTaxRegistrationType.NONE && !panOrVat) {
      throw new BadRequestException(
        taxRegistrationType === LedgerTaxRegistrationType.PAN
          ? "PAN number is required when PAN registration is selected."
          : "VAT/PAN number is required when VAT registration is selected.",
      );
    }
    const creditLimit = this.money(dto.creditLimit ?? 0);
    const creditDays = this.nonNegativeInt(
      dto.creditDays ?? 0,
      "Credit / payment days",
    );
    const notes = this.nullable(dto.notes);

    if (accountType === LedgerAccountType.Customer) {
      const normalizedPhone = this.normalizePhone(phone);
      const normalizedEmail = this.normalizeEmail(email);

      return this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
          WITH advisory_lock AS (
            SELECT pg_advisory_xact_lock(hashtext(${`ledger:customer:create:${businessId}`}))
          )
          SELECT 1::int AS "acquired"
          FROM advisory_lock
        `);

        const duplicateOr: Prisma.CustomerWhereInput[] = [];
        if (normalizedPhone) duplicateOr.push({ normalizedPhone });
        if (normalizedEmail) duplicateOr.push({ normalizedEmail });
        if (duplicateOr.length) {
          const duplicate = await tx.customer.findFirst({
            where: { businessId, OR: duplicateOr },
            select: {
              id: true,
              customerNumber: true,
              displayName: true,
              status: true,
            },
          });
          if (duplicate) {
            throw new ConflictException({
              code: "LEDGER_CUSTOMER_IDENTITY_ALREADY_EXISTS",
              customerId: duplicate.id,
              customerCode: `CUS-${String(duplicate.customerNumber).padStart(6, "0")}`,
              customerName: duplicate.displayName,
              customerStatus: duplicate.status,
              message:
                "A customer with this phone or email already exists. Use 'Use existing record' instead of creating a duplicate.",
            });
          }
        }

        const lastCustomer = await tx.customer.findFirst({
          where: { businessId },
          orderBy: { customerNumber: "desc" },
          select: { customerNumber: true },
        });
        const customerNumber = (lastCustomer?.customerNumber ?? 0) + 1;
        const customer = await tx.customer.create({
          data: {
            businessId,
            customerNumber,
            displayName: name,
            normalizedName: this.normalizeName(name),
            phone,
            normalizedPhone,
            email,
            normalizedEmail,
            panOrVat,
            address,
            notes,
            marketingConsent: false,
            createdByUserId: actor.userId,
            updatedByUserId: actor.userId,
          },
        });

        const canonicalCode = `CUS-${String(customerNumber).padStart(6, "0")}`;
        const code = await this.uniqueAccountCodeInTransaction(
          tx,
          businessId,
          LedgerAccountType.Customer,
          canonicalCode,
        );
        const account = await tx.ledgerAccount.create({
          data: {
            businessId,
            type: LedgerAccountType.Customer,
            status: LedgerAccountStatus.Active,
            customerReceivablePartyKind,
            code,
            name,
            phone,
            email,
            panOrVat,
            taxRegistrationType,
            address,
            contactPerson,
            creditLimit: D(creditLimit),
            creditDays,
            openingBalance: D(0),
            currentBalance: D(0),
            notes,
            createdById: actor.userId,
            createdByName: actor.name,
          },
        });
        const link = await tx.partyLedgerIdentityLink.create({
          data: {
            businessId,
            ledgerAccountId: account.id,
            identityType: PartyLedgerIdentityType.CUSTOMER,
            sourceEntityId: customer.id,
            linkedByUserId: actor.userId,
            linkedByName: actor.name,
            linkReason: reason,
          },
        });

        await tx.customerAuditEvent.create({
          data: {
            businessId,
            customerId: customer.id,
            actorUserId: actor.userId,
            action: "CUSTOMER_CREATED_FROM_LEDGER",
            reason,
            afterState: this.json(customer),
            metadata: {
              source: "LEDGER_ACCOUNTS",
              ledgerAccountId: account.id,
            } as Prisma.InputJsonValue,
          },
        });
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            ledgerAccountId: account.id,
            action: "LEDGER_CUSTOMER_ACCOUNT_CREATED",
            actorUserId: actor.userId,
            actorName: actor.name,
            reason,
            afterState: {
              account: this.accountJson(account),
              canonicalCustomerId: customer.id,
              identityLinkId: link.id,
            } as Prisma.InputJsonValue,
            metadata: {
              source: "LEDGER_ACCOUNTS",
              financialMutation: false,
              openingBalanceAuthority: "FINANCE_OPENING_BALANCES",
            } as Prisma.InputJsonValue,
          },
        });

        return {
          authorityVersion: this.authorityVersion,
          account: this.serializeAccount(account),
          link,
          canonicalIdentity: {
            authority: "Customer",
            id: customer.id,
            code: canonicalCode,
            name: customer.displayName,
            phone: customer.phone,
            email: customer.email,
            panOrVat: customer.panOrVat,
            address: customer.address,
            status: customer.status,
            canonicalVersion: customer.updatedAt.toISOString(),
          },
          financialMutationAllowedFromAccounts: false,
        };
      });
    }

    return this.prisma.$transaction(async (tx) => {
      if (accountType === LedgerAccountType.Staff && (phone || email)) {
        const duplicate = await tx.ledgerAccount.findFirst({
          where: {
            businessId,
            type: LedgerAccountType.Staff,
            OR: [
              ...(phone ? [{ phone }] : []),
              ...(email ? [{ email }] : []),
            ],
          },
          select: { id: true, code: true, name: true },
        });
        if (duplicate) {
          throw new ConflictException({
            code: "LEDGER_STAFF_IDENTITY_ALREADY_EXISTS",
            ledgerAccountId: duplicate.id,
            ledgerAccountCode: duplicate.code,
            ledgerAccountName: duplicate.name,
            message:
              "A Staff Ledger account already uses this phone or email. Open the existing account instead of creating a duplicate.",
          });
        }
      }
      const code = await this.nextLedgerNativeCode(tx, businessId, accountType);
      const account = await tx.ledgerAccount.create({
        data: {
          businessId,
          type: accountType,
          status: LedgerAccountStatus.Active,
          code,
          name,
          phone,
          email,
          panOrVat,
          taxRegistrationType,
          address,
          contactPerson,
          creditLimit: D(creditLimit),
          creditDays,
          openingBalance: D(0),
          currentBalance: D(0),
          notes,
          createdById: actor.userId,
          createdByName: actor.name,
        },
      });
      const link = await tx.partyLedgerIdentityLink.create({
        data: {
          businessId,
          ledgerAccountId: account.id,
          identityType: PartyLedgerIdentityType.OTHER_EXTERNAL,
          sourceEntityId: account.id,
          linkedByUserId: actor.userId,
          linkedByName: actor.name,
          linkReason: reason,
        },
      });
      await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          ledgerAccountId: account.id,
          action:
            accountType === LedgerAccountType.Staff
              ? "LEDGER_NATIVE_STAFF_ACCOUNT_CREATED"
              : "LEDGER_NATIVE_OTHER_ACCOUNT_CREATED",
          actorUserId: actor.userId,
          actorName: actor.name,
          reason,
          afterState: {
            account: this.accountJson(account),
            identityLinkId: link.id,
            canonicalAuthority: "LedgerAccount",
          } as Prisma.InputJsonValue,
          metadata: {
            source: "LEDGER_ACCOUNTS",
            financialMutation: false,
            openingBalanceAuthority: "FINANCE_OPENING_BALANCES",
          } as Prisma.InputJsonValue,
        },
      });

      return {
        authorityVersion: this.authorityVersion,
        account: this.serializeAccount(account),
        link,
        canonicalIdentity: this.ledgerNativeIdentity(account),
        financialMutationAllowedFromAccounts: false,
      };
    });
  }

  async profile(businessId: string, ledgerAccountId: string, outletId: string) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const link = await this.prisma.partyLedgerIdentityLink.findUnique({
      where: { ledgerAccountId: account.id },
    });
    const canonicalIdentity = link
      ? await this.loadCanonicalIdentity(
          businessId,
          link.identityType,
          link.sourceEntityId,
        )
      : null;
    const [activity, currentBalance] = await Promise.all([
      this.prisma.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          ledgerAccountId: account.id,
          OR: [
            { outletId },
            {
              outletId: null,
              action: { in: [...GLOBAL_LEDGER_AUDIT_ACTIONS] },
            },
          ],
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
      this.outletBalance(businessId, outletId, account.id),
    ]);

    return {
      authorityVersion: this.authorityVersion,
      account: this.serializeAccount({
        ...account,
        currentBalance,
      }),
      link,
      canonicalIdentity,
      activity,
      financialMutationAllowedFromAccounts: false,
      lifecyclePolicy:
        "Accounts maintains Ledger profile/tax/status independently. Linked identities synchronize when present; Collections and Payables move money.",
    };
  }

  async updateProfile(
    businessId: string,
    ledgerAccountId: string,
    dto: UpdateProfessionalLedgerProfileDto,
    actor: LedgerActor,
  ) {
    const reason = this.reason(dto.reason);
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const expectedVersion = this.positiveInt(
      dto.expectedAccountVersion,
      "Expected account version",
    );
    if (account.version !== expectedVersion) {
      throw new ConflictException(
        "Ledger account changed. Refresh before saving profile changes.",
      );
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException(
        "Archived accounts must be restored before profile changes.",
      );
    }

    const link = await this.prisma.partyLedgerIdentityLink.findUnique({
      where: { ledgerAccountId: account.id },
    });
    // Ledger Accounts must remain usable without optional CRM/Payroll modules.
    // Customer and Staff profiles may remain Ledger-native. Supplier master
    // authority stays with Procurement and must be linked before profile edits.
    if (account.type === LedgerAccountType.Supplier && !link) {
      throw new BadRequestException(
        "Supplier profile changes require the Procurement supplier identity to be linked first.",
      );
    }
    const beforeCanonical = link
      ? await this.loadCanonicalIdentity(
          businessId,
          link.identityType,
          link.sourceEntityId,
        )
      : null;

    const nextStatus =
      dto.status === "Inactive"
        ? LedgerAccountStatus.Inactive
        : dto.status === "Active"
          ? LedgerAccountStatus.Active
          : account.status;

    if (
      account.status === LedgerAccountStatus.Blocked &&
      dto.status !== undefined
    ) {
      throw new BadRequestException(
        "Credit-hold status must be changed through the governed hold/release action.",
      );
    }

    const nextName =
      dto.name !== undefined ? this.required(dto.name, "Account name") : account.name;
    const nextPhone =
      dto.phone !== undefined ? this.nullable(dto.phone) : account.phone;
    const nextEmail =
      dto.email !== undefined ? this.email(dto.email) : account.email;
    const nextPan =
      dto.panOrVat !== undefined
        ? this.upperNullable(dto.panOrVat)
        : account.panOrVat;
    const nextAddress =
      dto.address !== undefined ? this.nullable(dto.address) : account.address;
    const nextContact =
      dto.contactPerson !== undefined
        ? this.nullable(dto.contactPerson)
        : account.contactPerson;
    const nextLimit =
      dto.creditLimit !== undefined
        ? this.money(dto.creditLimit)
        : Number(account.creditLimit);
    const nextDays =
      dto.creditDays !== undefined
        ? this.nonNegativeInt(dto.creditDays, "Credit / payment days")
        : account.creditDays;
    const nextTaxType =
      dto.taxRegistrationType !== undefined
        ? this.taxRegistrationType(
            dto.taxRegistrationType,
            account.type === LedgerAccountType.Staff,
          )
        : account.taxRegistrationType;
    const currentCustomerReceivablePartyKind =
      account.type === LedgerAccountType.Customer
        ? account.customerReceivablePartyKind ??
          CustomerReceivablePartyKind.INDIVIDUAL
        : null;
    const nextCustomerReceivablePartyKind =
      account.type === LedgerAccountType.Customer
        ? dto.customerReceivablePartyKind !== undefined
          ? this.customerReceivablePartyKind(
              dto.customerReceivablePartyKind,
            )
          : currentCustomerReceivablePartyKind
        : null;
    const nextNotes =
      dto.notes !== undefined ? this.nullable(dto.notes) : account.notes;

    if (
      account.type === LedgerAccountType.Customer &&
      currentCustomerReceivablePartyKind !==
        nextCustomerReceivablePartyKind &&
      Math.abs(Number(account.currentBalance)) > 0.005
    ) {
      throw new ConflictException(
        "Customer / Company classification cannot change while the receivable account has a non-zero balance. Settle or govern the existing receivable first.",
      );
    }

    if (
      nextCustomerReceivablePartyKind ===
        CustomerReceivablePartyKind.COMPANY &&
      (nextTaxType === LedgerTaxRegistrationType.NONE || !nextPan)
    ) {
      throw new BadRequestException(
        "Company credit accounts require PAN or VAT registration and a PAN/VAT number.",
      );
    }

    if (
      account.type === LedgerAccountType.Customer &&
      nextLimit > 0
    ) {
      if (
        !link ||
        link.identityType !== PartyLedgerIdentityType.CUSTOMER
      ) {
        throw new BadRequestException(
          "Link this ledger account to the canonical Customer CRM identity before enabling customer credit.",
        );
      }
      const activeCustomer = await this.prisma.customer.findFirst({
        where: {
          id: link.sourceEntityId,
          businessId,
          status: "ACTIVE",
          mergedIntoCustomerId: null,
        },
        select: { id: true },
      });
      if (!activeCustomer) {
        throw new BadRequestException(
          "The linked Customer CRM identity is not active. New credit cannot be enabled.",
        );
      }
    }

    if (
      account.type === LedgerAccountType.Staff &&
      nextTaxType === LedgerTaxRegistrationType.VAT
    ) {
      throw new BadRequestException(
        "Staff Ledger accounts support PAN or no tax registration, not VAT.",
      );
    }

    return this.prisma.$transaction(async (tx) => {
      let canonicalAfter: Record<string, unknown> | null = beforeCanonical;

      if (link?.identityType === PartyLedgerIdentityType.CUSTOMER) {
        const customer = await tx.customer.findFirst({
          where: { id: link.sourceEntityId, businessId },
        });
        if (!customer) throw new NotFoundException("Linked Customer was not found.");

        const expectedCanonical = this.clean(dto.expectedCanonicalVersion);
        if (
          expectedCanonical &&
          customer.updatedAt.toISOString() !== expectedCanonical
        ) {
          throw new ConflictException(
            "Customer profile changed. Refresh before saving.",
          );
        }

        const normalizedPhone = this.normalizePhone(nextPhone);
        const normalizedEmail = this.normalizeEmail(nextEmail);
        if (normalizedPhone) {
          const duplicate = await tx.customer.findFirst({
            where: {
              businessId,
              normalizedPhone,
              NOT: { id: customer.id },
            },
            select: { id: true },
          });
          if (duplicate) {
            throw new ConflictException(
              "Another Customer already uses this phone number.",
            );
          }
        }
        if (normalizedEmail) {
          const duplicate = await tx.customer.findFirst({
            where: {
              businessId,
              normalizedEmail,
              NOT: { id: customer.id },
            },
            select: { id: true },
          });
          if (duplicate) {
            throw new ConflictException(
              "Another Customer already uses this email address.",
            );
          }
        }

        const updatedCustomer = await tx.customer.update({
          where: { id: customer.id },
          data: {
            displayName: nextName,
            normalizedName: this.normalizeName(nextName),
            phone: nextPhone,
            normalizedPhone,
            email: nextEmail,
            normalizedEmail,
            panOrVat: nextPan,
            address: nextAddress,
            notes: nextNotes,
            updatedByUserId: actor.userId,
          },
        });
        await tx.customerAuditEvent.create({
          data: {
            businessId,
            customerId: customer.id,
            actorUserId: actor.userId,
            action: "CUSTOMER_PROFILE_UPDATED_FROM_LEDGER",
            reason,
            beforeState: this.json(customer),
            afterState: this.json(updatedCustomer),
            metadata: {
              source: "LEDGER_ACCOUNTS",
              ledgerAccountId: account.id,
            } as Prisma.InputJsonValue,
          },
        });
        canonicalAfter = {
          authority: "Customer",
          id: updatedCustomer.id,
          code: `CUS-${String(updatedCustomer.customerNumber).padStart(6, "0")}`,
          name: updatedCustomer.displayName,
          phone: updatedCustomer.phone,
          email: updatedCustomer.email,
          panOrVat: updatedCustomer.panOrVat,
          address: updatedCustomer.address,
          status: updatedCustomer.status,
          canonicalVersion: updatedCustomer.updatedAt.toISOString(),
        };
      }

      if (link?.identityType === PartyLedgerIdentityType.SUPPLIER) {
        const supplier = await tx.inventorySupplier.findFirst({
          where: { id: link.sourceEntityId, businessId },
          include: { procurementProfile: true },
        });
        if (!supplier) throw new NotFoundException("Linked Supplier was not found.");

        const duplicateName = await tx.inventorySupplier.findFirst({
          where: {
            businessId,
            name: nextName,
            NOT: { id: supplier.id },
          },
          select: { id: true },
        });
        if (duplicateName) {
          throw new ConflictException(
            "Another Supplier already uses this name.",
          );
        }

        const profile = supplier.procurementProfile;
        const supplierProfileFieldsRequested =
          dto.panOrVat !== undefined ||
          dto.taxRegistrationType !== undefined ||
          dto.contactPerson !== undefined ||
          dto.creditLimit !== undefined ||
          dto.creditDays !== undefined;
        if (!profile && supplierProfileFieldsRequested) {
          throw new BadRequestException(
            "Complete this Supplier's Vendor Profile in Procurement before changing PAN/VAT, contact person, payment terms, or credit limit from Ledger.",
          );
        }

        const expectedCanonical = this.optionalPositiveInt(
          dto.expectedCanonicalVersion,
        );
        if (
          profile &&
          expectedCanonical !== undefined &&
          expectedCanonical !== profile.version
        ) {
          throw new ConflictException(
            "Supplier profile changed. Refresh before saving.",
          );
        }

        const updatedSupplier = await tx.inventorySupplier.update({
          where: { id: supplier.id },
          data: {
            name: nextName,
            phone: nextPhone,
            email: nextEmail,
            address: nextAddress,
            note: nextNotes,
          },
        });

        let updatedProfile = profile;
        if (profile) {
          updatedProfile = await tx.procurementVendorProfile.update({
            where: { id: profile.id },
            data: {
              taxRegistrationNumber: nextPan,
              contactPerson: nextContact,
              paymentTermDays: nextDays,
              creditLimit: D(nextLimit),
              version: { increment: 1 },
            },
          });
        }

        await tx.procurementAuditEvent.create({
          data: {
            businessId,
            entityType: "VENDOR",
            entityId: profile?.id ?? supplier.id,
            action: "VENDOR_PROFILE_UPDATED_FROM_LEDGER",
            actorUserId: actor.userId,
            previousState: this.json(supplier),
            nextState: this.json({
              supplier: updatedSupplier,
              procurementProfile: updatedProfile,
            }),
            reason,
            metadata: {
              source: "LEDGER_ACCOUNTS",
              ledgerAccountId: account.id,
            } as Prisma.InputJsonValue,
          },
        });

        canonicalAfter = {
          authority: "InventorySupplier+ProcurementVendorProfile",
          id: updatedSupplier.id,
          code: updatedProfile?.vendorCode ?? null,
          name: updatedSupplier.name,
          phone: updatedSupplier.phone,
          email: updatedSupplier.email,
          panOrVat: updatedProfile?.taxRegistrationNumber ?? null,
          address: updatedSupplier.address,
          contactPerson: updatedProfile?.contactPerson ?? null,
          paymentTermDays: updatedProfile?.paymentTermDays ?? nextDays,
          creditLimit: updatedProfile?.creditLimit?.toFixed(2) ?? nextLimit.toFixed(2),
          status:
            updatedProfile?.status ??
            (updatedSupplier.isActive ? "ACTIVE" : "INACTIVE"),
          canonicalVersion: updatedProfile?.version ?? null,
        };
      }

      if (link?.identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE) {
        const employee = await tx.workforceEmployee.findFirst({
          where: { id: link.sourceEntityId, businessId },
        });
        if (!employee) {
          throw new NotFoundException("Linked Workforce Employee was not found.");
        }
        const expectedCanonical = this.optionalPositiveInt(
          dto.expectedCanonicalVersion,
        );
        if (
          expectedCanonical !== undefined &&
          expectedCanonical !== employee.version
        ) {
          throw new ConflictException(
            "Staff profile changed. Refresh before saving.",
          );
        }

        const updatedEmployee = await tx.workforceEmployee.update({
          where: { id: employee.id },
          data: {
            fullName: nextName,
            phone: nextPhone,
            email: nextEmail,
            statutoryPan: nextPan,
            notes: nextNotes,
            version: { increment: 1 },
          },
        });

        await tx.workforceAuditEvent.create({
          data: {
            id: randomUUID(),
            businessId,
            entityType: "EMPLOYEE",
            entityId: employee.id,
            action: "WORKFORCE_EMPLOYEE_PROFILE_UPDATED_FROM_LEDGER",
            actorUserId: actor.userId,
            reason,
            previousState: this.json(employee),
            nextState: this.json(updatedEmployee),
            metadata: {
              source: "LEDGER_ACCOUNTS",
              ledgerAccountId: account.id,
              employmentLifecycleChanged: false,
            } as Prisma.InputJsonValue,
          },
        });

        canonicalAfter = {
          authority: "WorkforceEmployee",
          id: updatedEmployee.id,
          code: updatedEmployee.employeeNumber,
          name: updatedEmployee.fullName,
          phone: updatedEmployee.phone,
          email: updatedEmployee.email,
          panOrVat: updatedEmployee.statutoryPan,
          address: nextAddress,
          status: updatedEmployee.status,
          department: updatedEmployee.department,
          designation: updatedEmployee.designation,
          canonicalVersion: updatedEmployee.version,
        };
      }

      const updatedCount = await tx.ledgerAccount.updateMany({
        where: { id: account.id, businessId, version: expectedVersion },
        data: {
          name: nextName,
          phone: nextPhone,
          email: nextEmail,
          panOrVat: nextPan,
          taxRegistrationType: nextTaxType,
          customerReceivablePartyKind:
            nextCustomerReceivablePartyKind,
          address: nextAddress,
          contactPerson: nextContact,
          creditLimit: D(nextLimit),
          creditDays: nextDays,
          notes: nextNotes,
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (updatedCount.count !== 1) {
        throw new ConflictException(
          "Ledger account changed while saving. Refresh and retry.",
        );
      }

      const updatedAccount = await tx.ledgerAccount.findUnique({
        where: { id: account.id },
      });
      if (!updatedAccount) {
        throw new NotFoundException("Ledger account was not found after update.");
      }

      if (!link || link.identityType === PartyLedgerIdentityType.OTHER_EXTERNAL) {
        canonicalAfter = this.ledgerNativeIdentity(updatedAccount);
      }

      await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          ledgerAccountId: account.id,
          action: "ACCOUNT_PROFILE_UPDATED",
          actorUserId: actor.userId,
          actorName: actor.name,
          reason,
          beforeState: {
            account: this.accountJson(account),
            canonicalIdentity: beforeCanonical,
          } as Prisma.InputJsonValue,
          afterState: {
            account: this.accountJson(updatedAccount),
            canonicalIdentity: canonicalAfter,
          } as Prisma.InputJsonValue,
          metadata: {
            source: "LEDGER_ACCOUNTS",
            financialMutation: false,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        authorityVersion: this.authorityVersion,
        account: this.serializeAccount(updatedAccount),
        link,
        canonicalIdentity: canonicalAfter,
        financialMutationAllowedFromAccounts: false,
      };
    });
  }


  async openItems(
    businessId: string,
    ledgerAccountId: string,
    outletId: string,
    query: ProfessionalLedgerOpenItemsQueryDto,
  ) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });

    if (account.type === LedgerAccountType.Supplier) {
      const currentBalance = await this.outletBalance(
        businessId,
        outletId,
        account.id,
      );
      return {
        authorityVersion: this.authorityVersion,
        accountId: account.id,
        accountType: account.type,
        sourceAuthority: "LEDGER_PAYABLES",
        handledByPayables: true,
        message:
          "Supplier bill-level open items are governed from Ledger Payables using approved Procurement Supplier Bills.",
        items: [],
        pagination: buildPaginationMeta(
          {
            page: 1,
            pageSize: parsed.pageSize,
            total: 0,
            itemCount: 0,
          },
          { emptyTotalPages: 0 },
        ),
        summary: {
          outstandingAmount: D(currentBalance).abs().toFixed(2),
          openItemCount: 0,
          current: "0.00",
          d30: "0.00",
          d60: "0.00",
          d90: "0.00",
          old: "0.00",
        },
        dateDisplayPolicy: "ENGLISH_AD",
      };
    }

    const candidates = await this.prisma.ledgerEntry.findMany({
      where: {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        isVoided: false,
        kind: { not: LedgerEntryKind.Void },
      },
      include: {
        businessDay: {
          select: { businessDate: true },
        },
        allocationsAsTarget: {
          where: { outletId },
          include: {
            sourceEntry: {
              select: {
                id: true,
                isVoided: true,
              },
            },
          },
        },
      },
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });

    const openRows = candidates
      .map((entry) => {
        const allocated = entry.allocationsAsTarget.reduce(
          (sum, allocation) =>
            allocation.sourceEntry?.isVoided
              ? sum
              : sum.add(D(allocation.amount ?? 0)),
          D(0),
        );
        const original = D(entry.debitAmount ?? 0);
        const remaining = original.sub(allocated);
        return {
          entry,
          original,
          allocated,
          remaining,
        };
      })
      .filter((row) => row.remaining.greaterThan(0));

    const total = openRows.length;
    const resolved = resolvePaginationForTotal(parsed, total, {
      emptyTotalPages: 0,
    });
    const pageRows = openRows.slice(
      resolved.skip,
      resolved.skip + resolved.pageSize,
    );

    const taxInvoiceIds = Array.from(
      new Set(
        pageRows
          .map((row) => row.entry.taxInvoiceId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const paymentReceiptIds = Array.from(
      new Set(
        pageRows
          .map((row) => row.entry.paymentReceiptId)
          .filter((value): value is string => Boolean(value)),
      ),
    );

    const [taxInvoices, paymentReceipts] = await Promise.all([
      taxInvoiceIds.length
        ? this.prisma.taxInvoice.findMany({
            where: { businessId, id: { in: taxInvoiceIds } },
            select: {
              id: true,
              invoiceCode: true,
              fiscalYear: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      paymentReceiptIds.length
        ? this.prisma.paymentReceipt.findMany({
            where: { businessId, outletId, id: { in: paymentReceiptIds } },
            select: {
              id: true,
              receiptNumber: true,
              source: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const invoiceMap = new Map<string, any>(
      (taxInvoices as any[]).map((row: any) => [row.id, row]),
    );
    const receiptMap = new Map<string, any>(
      (paymentReceipts as any[]).map((row: any) => [row.id, row]),
    );

    const today = this.startOfDay();
    const agingTotals = {
      current: D(0),
      d30: D(0),
      d60: D(0),
      d90: D(0),
      old: D(0),
    };

    for (const row of openRows) {
      const due = row.entry.dueDate
        ? this.startOfDay(row.entry.dueDate)
        : null;
      if (!due || due.getTime() >= today.getTime()) {
        agingTotals.current = agingTotals.current.add(row.remaining);
        continue;
      }
      const days = Math.max(
        1,
        Math.floor((today.getTime() - due.getTime()) / 86_400_000),
      );
      if (days <= 30) agingTotals.d30 = agingTotals.d30.add(row.remaining);
      else if (days <= 60) agingTotals.d60 = agingTotals.d60.add(row.remaining);
      else if (days <= 90) agingTotals.d90 = agingTotals.d90.add(row.remaining);
      else agingTotals.old = agingTotals.old.add(row.remaining);
    }

    const outstanding = openRows.reduce(
      (sum, row) => sum.add(row.remaining),
      D(0),
    );

    return {
      authorityVersion: this.authorityVersion,
      accountId: account.id,
      accountType: account.type,
      sourceAuthority: "LEDGER_ENTRY_ALLOCATION",
      handledByPayables: false,
      items: pageRows.map((row) => {
        const entry = row.entry;
        const invoice = entry.taxInvoiceId
          ? invoiceMap.get(entry.taxInvoiceId)
          : undefined;
        const receipt = entry.paymentReceiptId
          ? receiptMap.get(entry.paymentReceiptId)
          : undefined;
        const documentNumber =
          invoice?.invoiceCode ??
          receipt?.receiptNumber ??
          entry.sourceReference ??
          entry.sourceId ??
          entry.id;
        const due = entry.dueDate
          ? this.startOfDay(entry.dueDate)
          : null;
        const overdueDays =
          due && due.getTime() < today.getTime()
            ? Math.max(
                1,
                Math.floor((today.getTime() - due.getTime()) / 86_400_000),
              )
            : 0;

        return {
          id: entry.id,
          documentNumber,
          documentType: invoice
            ? "Sales Invoice"
            : receipt
              ? String(receipt.source).replace(/([a-z])([A-Z])/g, "$1 $2")
              : this.documentType(entry.kind, entry.sourceType),
          businessDate: (
            entry.businessDay?.businessDate ?? entry.createdAt
          ).toISOString(),
          dueDate: entry.dueDate?.toISOString() ?? null,
          description: entry.description,
          originalAmount: row.original.toFixed(2),
          allocatedAmount: row.allocated.toFixed(2),
          outstandingAmount: row.remaining.toFixed(2),
          overdueDays,
          agingBucket: this.agingBucket(entry.dueDate),
          sourceDocument: {
            type: invoice
              ? "TAX_INVOICE"
              : receipt
                ? "PAYMENT_RECEIPT"
                : entry.sourceType,
            id: invoice?.id ?? receipt?.id ?? entry.sourceId ?? null,
            number: documentNumber,
            fiscalYear: invoice?.fiscalYear?.name ?? null,
          },
        };
      }),
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total,
          itemCount: pageRows.length,
        },
        { emptyTotalPages: 0 },
      ),
      summary: {
        outstandingAmount: outstanding.toFixed(2),
        openItemCount: total,
        current: agingTotals.current.toFixed(2),
        d30: agingTotals.d30.toFixed(2),
        d60: agingTotals.d60.toFixed(2),
        d90: agingTotals.d90.toFixed(2),
        old: agingTotals.old.toFixed(2),
      },
      dateDisplayPolicy: "ENGLISH_AD",
    };
  }

  async activity(
    businessId: string,
    ledgerAccountId: string,
    outletId: string,
    query: ProfessionalLedgerActivityQueryDto,
  ) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const action = this.clean(query.action);
    const where: Prisma.PartyLedgerAuditEventWhereInput = {
      businessId,
      ledgerAccountId: account.id,
      ...(action ? { action } : {}),
      OR: [
        { outletId },
        {
          outletId: null,
          action: { in: [...GLOBAL_LEDGER_AUDIT_ACTIONS] },
        },
      ],
    };
    const total = await this.prisma.partyLedgerAuditEvent.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total, {
      emptyTotalPages: 0,
    });
    const items = await this.prisma.partyLedgerAuditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: resolved.skip,
      take: resolved.pageSize,
    });

    return {
      authorityVersion: this.authorityVersion,
      accountId: account.id,
      items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total,
          itemCount: items.length,
        },
        { emptyTotalPages: 0 },
      ),
      dateDisplayPolicy: "ENGLISH_AD",
    };
  }

  async payablesQueue(
    businessId: string,
    outletId: string,
    query: ProfessionalLedgerPayablesQueryDto,
  ) {
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = this.clean(query.search).toLowerCase();
    const dueState = query.dueState ?? "All";
    const aging = query.aging ?? "All";
    const handoffStatus = query.handoffStatus ?? "All";
    const sort = query.sort ?? "Due Date";
    const today = this.startOfDay();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Procurement remains the supplier-bill lifecycle authority. Ledger derives
    // settlement state from the SupplierPurchase entry and active allocations;
    // a bill stays APPROVED in Procurement even after it is fully paid.
    const approvedBills = await this.prisma.procurementSupplierBill.findMany({
      where: {
        businessId,
        outletId,
        status: ProcurementSupplierBillStatus.APPROVED,
      },
      include: {
        supplier: {
          select: {
            id: true,
            name: true,
            phone: true,
            procurementProfile: {
              select: {
                vendorCode: true,
                taxRegistrationNumber: true,
              },
            },
          },
        },
        purchaseOrder: {
          select: {
            id: true,
            poNumber: true,
          },
        },
        financeHandoff: {
          select: {
            id: true,
            status: true,
            acceptedAccountingEventId: true,
            postedJournalId: true,
            failureMessage: true,
            updatedAt: true,
          },
        },
      },
    });

    const billIds = approvedBills.map((row) => row.id);
    const supplierIds = Array.from(new Set(approvedBills.map((row) => row.supplierId)));
    const [payableEntries, supplierLinks] = await Promise.all([
      billIds.length
        ? this.prisma.ledgerEntry.findMany({
            where: {
              businessId,
              outletId,
              kind: LedgerEntryKind.SupplierPurchase,
              sourceType: LedgerSourceType.SupplierBill,
              sourceId: { in: billIds },
              isVoided: false,
            },
            include: {
              allocationsAsTarget: {
                where: { outletId },
                include: {
                  sourceEntry: {
                    select: {
                      id: true,
                      kind: true,
                      isVoided: true,
                    },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
      supplierIds.length
        ? this.prisma.partyLedgerIdentityLink.findMany({
            where: {
              businessId,
              identityType: PartyLedgerIdentityType.SUPPLIER,
              sourceEntityId: { in: supplierIds },
            },
            include: {
              ledgerAccount: {
                select: {
                  id: true,
                  code: true,
                  status: true,
                  currentBalance: true,
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const supplierOutletBalances = await this.outletBalanceMap(
      businessId,
      outletId,
      (supplierLinks as any[])
        .map((link) => link.ledgerAccount?.id)
        .filter((value): value is string => Boolean(value)),
    );

    const entryMap = new Map<string, any>();
    for (const entry of payableEntries as any[]) {
      if (entry.sourceId && !entryMap.has(entry.sourceId)) {
        entryMap.set(entry.sourceId, entry);
      }
    }
    const supplierLinkMap = new Map<string, any>(
      (supplierLinks as any[]).map((link) => [link.sourceEntityId, link]),
    );

    const mapped = approvedBills.map((row) => {
      const entry = entryMap.get(row.id);
      const originalAmount = D(entry?.debitAmount ?? row.totalAmount);
      const allocatedAmount = D(
        (entry?.allocationsAsTarget ?? []).reduce(
          (sum: Prisma.Decimal, allocation: any) =>
            allocation.sourceEntry?.isVoided
              ? sum
              : sum.add(D(allocation.amount)),
          D(0),
        ),
      );
      const outstandingAmount = Prisma.Decimal.max(
        D(0),
        originalAmount.minus(allocatedAmount),
      );
      const link = supplierLinkMap.get(row.supplierId);
      const account = link?.ledgerAccount ?? null;
      const overdueDays = row.dueDate
        ? Math.max(
            0,
            Math.floor(
              (today.getTime() - this.startOfDay(row.dueDate).getTime()) /
                86_400_000,
            ),
          )
        : 0;
      const financePosted =
        row.financeHandoff?.status === ProcurementFinanceHandoffStatus.POSTED;
      const paymentEligible = Boolean(
        outstandingAmount.greaterThan(0) &&
          entry &&
          financePosted &&
          account &&
          account.status !== LedgerAccountStatus.Archived,
      );

      let paymentState = "Awaiting Settlement";
      if (!entry) paymentState = "Ledger Attention";
      else if (row.financeHandoff?.status === ProcurementFinanceHandoffStatus.FAILED)
        paymentState = "Finance Attention";
      else if (!financePosted) paymentState = "Awaiting Finance";
      else if (!outstandingAmount.greaterThan(0)) paymentState = "Settled";
      else if (row.dueDate && row.dueDate.getTime() < today.getTime())
        paymentState = "Overdue";

      return {
        id: row.id,
        supplierId: row.supplierId,
        supplierName: row.supplier.name,
        supplierCode:
          row.supplier.procurementProfile?.vendorCode ??
          `SUP-${row.supplierId.slice(-6)}`,
        supplierPhone: row.supplier.phone,
        supplierPanOrVat:
          row.supplier.procurementProfile?.taxRegistrationNumber ?? null,
        ledgerAccountId: account?.id ?? null,
        ledgerAccountCode: account?.code ?? null,
        supplierLedgerBalance: D(
          account
            ? supplierOutletBalances.get(account.id) ?? D(0)
            : D(0),
        ).toFixed(2),
        ledgerEntryId: entry?.id ?? null,
        billNumber: row.billNumber,
        vendorInvoiceNumber: row.vendorInvoiceNumber,
        purchaseOrderId: row.purchaseOrderId,
        purchaseOrderNumber: row.purchaseOrder.poNumber,
        invoiceDate: row.invoiceDate.toISOString(),
        dueDate: row.dueDate?.toISOString() ?? null,
        currency: row.currency,
        originalAmount: originalAmount.toFixed(2),
        allocatedAmount: allocatedAmount.toFixed(2),
        outstandingAmount: outstandingAmount.toFixed(2),
        approvedAmount: outstandingAmount.toFixed(2),
        matchStatus: row.matchStatus,
        billStatus: row.status,
        handoffStatus: row.financeHandoff?.status ?? null,
        financeHandoffId: row.financeHandoff?.id ?? null,
        postedJournalId: row.financeHandoff?.postedJournalId ?? null,
        financeFailureMessage: row.financeHandoff?.failureMessage ?? null,
        financePosted,
        paymentEligible,
        overdueDays,
        agingBucket: this.agingBucket(row.dueDate),
        paymentState,
      };
    });

    const openRows = mapped.filter((row) => D(row.outstandingAmount).greaterThan(0));
    const supplierTotals = new Map<string, { amount: Prisma.Decimal; count: number; financePostedAmount: Prisma.Decimal }>();
    for (const row of openRows) {
      const current = supplierTotals.get(row.supplierId) ?? {
        amount: D(0),
        count: 0,
        financePostedAmount: D(0),
      };
      current.amount = current.amount.add(D(row.outstandingAmount));
      current.count += 1;
      if (row.financePosted) {
        current.financePostedAmount = current.financePostedAmount.add(D(row.outstandingAmount));
      }
      supplierTotals.set(row.supplierId, current);
    }
    for (const row of openRows) {
      const totals = supplierTotals.get(row.supplierId)!;
      (row as any).supplierOutstandingAmount = totals.amount.toFixed(2);
      (row as any).supplierFinancePostedAmount = totals.financePostedAmount.toFixed(2);
      (row as any).supplierOpenBillCount = totals.count;
    }

    const matchesSearch = (row: any) =>
      !search ||
      [
        row.supplierName,
        row.supplierCode,
        row.vendorInvoiceNumber,
        row.billNumber,
        row.purchaseOrderNumber,
        row.supplierPanOrVat,
      ].some((value) => String(value ?? "").toLowerCase().includes(search));
    const matchesDue = (row: any) => {
      const due = row.dueDate ? this.startOfDay(new Date(row.dueDate)) : null;
      if (dueState === "All") return true;
      if (dueState === "NoDueDate") return !due;
      if (!due) return false;
      if (dueState === "DueToday") return due.getTime() >= today.getTime() && due.getTime() < tomorrow.getTime();
      if (dueState === "Overdue") return due.getTime() < today.getTime();
      if (dueState === "Current") return due.getTime() >= tomorrow.getTime();
      return true;
    };
    const matchesAging = (row: any) => aging === "All" || row.agingBucket === aging;
    const matchesHandoff = (row: any) =>
      handoffStatus === "All" || String(row.handoffStatus ?? "") === handoffStatus;

    let filtered = openRows.filter(
      (row) => matchesSearch(row) && matchesDue(row) && matchesAging(row) && matchesHandoff(row),
    );
    filtered = [...filtered].sort((a: any, b: any) => {
      if (sort === "Highest Amount") return D(b.outstandingAmount).cmp(D(a.outstandingAmount));
      if (sort === "Oldest Bill") return new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime();
      if (sort === "Newest Bill") return new Date(b.invoiceDate).getTime() - new Date(a.invoiceDate).getTime();
      if (sort === "Supplier A-Z") return a.supplierName.localeCompare(b.supplierName) || new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime();
      const aDue = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
      const bDue = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
      return aDue - bDue || new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime();
    });

    const total = filtered.length;
    const resolved = resolvePaginationForTotal(parsed, total, {
      emptyTotalPages: 0,
    });
    const rows = filtered.slice(resolved.skip, resolved.skip + resolved.pageSize);

    const globalSummary = openRows.reduce(
      (summary, row: any) => {
        const amount = D(row.outstandingAmount);
        summary.approvedAmount = summary.approvedAmount.add(amount);
        if (row.financePosted) summary.financePostedAmount = summary.financePostedAmount.add(amount);
        if (row.handoffStatus === ProcurementFinanceHandoffStatus.READY) summary.readyForFinanceCount += 1;
        if (row.handoffStatus === ProcurementFinanceHandoffStatus.FAILED) summary.financeAttentionCount += 1;
        const due = row.dueDate ? this.startOfDay(new Date(row.dueDate)) : null;
        if (due && due.getTime() < today.getTime()) summary.overdueAmount = summary.overdueAmount.add(amount);
        if (due && due.getTime() >= today.getTime() && due.getTime() < tomorrow.getTime()) summary.dueTodayAmount = summary.dueTodayAmount.add(amount);
        const bucket = row.agingBucket as
          | "No due date"
          | "Current"
          | "1-30"
          | "31-60"
          | "61-90"
          | "90+";
        if (bucket === "No due date") {
          // Keep the row-level "No due date" label/filter, but classify undated
          // payables as Current in the aggregate aging summary. This mirrors the
          // existing open-items aging summary and prevents an undefined bucket.
          summary.aging.Current = summary.aging.Current.add(amount);
        } else {
          summary.aging[bucket] = summary.aging[bucket].add(amount);
        }
        return summary;
      },
      {
        approvedAmount: D(0),
        financePostedAmount: D(0),
        overdueAmount: D(0),
        dueTodayAmount: D(0),
        readyForFinanceCount: 0,
        financeAttentionCount: 0,
        aging: {
          Current: D(0),
          "1-30": D(0),
          "31-60": D(0),
          "61-90": D(0),
          "90+": D(0),
        },
      },
    );

    return {
      authorityVersion: this.authorityVersion,
      sourceAuthority: "PROCUREMENT_SUPPLIER_BILL",
      paymentExecutionAllowed: true,
      items: rows,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total,
          itemCount: rows.length,
        },
        { emptyTotalPages: 0 },
      ),
      summary: {
        approvedAmount: globalSummary.approvedAmount.toFixed(2),
        financePostedAmount: globalSummary.financePostedAmount.toFixed(2),
        overdueAmount: globalSummary.overdueAmount.toFixed(2),
        dueTodayAmount: globalSummary.dueTodayAmount.toFixed(2),
        readyForFinanceCount: globalSummary.readyForFinanceCount,
        financeAttentionCount: globalSummary.financeAttentionCount,
        aging: {
          Current: globalSummary.aging.Current.toFixed(2),
          "1-30": globalSummary.aging["1-30"].toFixed(2),
          "31-60": globalSummary.aging["31-60"].toFixed(2),
          "61-90": globalSummary.aging["61-90"].toFixed(2),
          "90+": globalSummary.aging["90+"].toFixed(2),
        },
      },
      filters: {
        search: query.search ?? "",
        dueState,
        aging,
        handoffStatus,
        sort,
      },
      dateDisplayPolicy: "ENGLISH_AD",
    };
  }

  async statement(
    businessId: string,
    ledgerAccountId: string,
    outletId: string,
    query: ProfessionalLedgerStatementQueryDto,
  ) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const currentBalance = await this.outletBalance(
      businessId,
      outletId,
      account.id,
    );
    const fiscalYears = await this.prisma.fiscalYear.findMany({
      where: { businessId },
      orderBy: [{ startsAt: "desc" }, { name: "desc" }],
      select: {
        id: true,
        name: true,
        startsAt: true,
        endsAt: true,
        isActive: true,
      },
    });
    if (!fiscalYears.length) {
      throw new BadRequestException(
        "No fiscal-year authority exists for this business.",
      );
    }

    const requested = this.clean(query.fiscalYear);
    const localDate = zonedDateKey(
      new Date(),
      SYSTEM_NEPAL_FISCAL_AUTHORITY_TIMEZONE,
    );
    const currentResolution = resolveFiscalYearForDate(
      fiscalYears,
      localDate,
    );

    if (currentResolution.overlapping.length > 0) {
      throw new ConflictException(
        "Multiple fiscal-year records overlap the current Nepal business date. Ledger statement selection is blocked until fiscal authority is repaired.",
      );
    }

    const currentFiscalYear = currentResolution.match;
    if (!currentFiscalYear) {
      throw new BadRequestException(
        `No configured fiscal year contains the current Nepal business date ${localDate}.`,
      );
    }

    const selected = requested
      ? fiscalYears.find((row) => row.name === requested)
      : currentFiscalYear;

    if (!selected) {
      throw new BadRequestException(
        `Fiscal Year ${requested} is not configured for this business.`,
      );
    }

    if (selected.startsAt.getTime() > currentFiscalYear.startsAt.getTime()) {
      throw new BadRequestException(
        `Fiscal Year ${selected.name} has not started yet and cannot be viewed in Ledger statements.`,
      );
    }

    const selectableFiscalYears = fiscalYears.filter(
      (row) => row.startsAt.getTime() <= currentFiscalYear.startsAt.getTime(),
    );

    const fiscalStartKey = selected.startsAt.toISOString().slice(0, 10);
    const fiscalEndKey = selected.endsAt.toISOString().slice(0, 10);
    const requestedFrom = this.clean(query.from);
    const requestedTo = this.clean(query.to);

    if (requestedFrom && (requestedFrom < fiscalStartKey || requestedFrom > fiscalEndKey)) {
      throw new BadRequestException(
        `Statement From date must be inside FY ${selected.name} (${fiscalStartKey} to ${fiscalEndKey}).`,
      );
    }
    if (requestedTo && (requestedTo < fiscalStartKey || requestedTo > fiscalEndKey)) {
      throw new BadRequestException(
        `Statement To date must be inside FY ${selected.name} (${fiscalStartKey} to ${fiscalEndKey}).`,
      );
    }
    if (requestedFrom && requestedTo && requestedFrom > requestedTo) {
      throw new BadRequestException(
        "Statement From date cannot be after the To date.",
      );
    }

    const fromBoundary = requestedFrom
      ? new Date(`${requestedFrom}T00:00:00.000+05:45`)
      : selected.startsAt;
    const toBoundary = requestedTo
      ? new Date(`${requestedTo}T23:59:59.999+05:45`)
      : selected.endsAt;
    const periodStartsAt = new Date(
      Math.max(selected.startsAt.getTime(), fromBoundary.getTime()),
    );
    const periodEndsAt = new Date(
      Math.min(selected.endsAt.getTime(), toBoundary.getTime()),
    );

    if (periodStartsAt.getTime() > periodEndsAt.getTime()) {
      throw new BadRequestException("The selected statement date range is invalid.");
    }

    const beforeWhere: Prisma.LedgerEntryWhereInput = {
      businessId,
      outletId,
      accountId: account.id,
      isVoided: false,
      kind: { not: LedgerEntryKind.Void },
      OR: [
        {
          businessDay: {
            is: { businessDate: { lt: periodStartsAt } },
          },
        },
        {
          businessDayId: null,
          createdAt: { lt: periodStartsAt },
        },
      ],
    };
    const periodWhere: Prisma.LedgerEntryWhereInput = {
      businessId,
      outletId,
      accountId: account.id,
      isVoided: false,
      kind: { not: LedgerEntryKind.Void },
      OR: [
        {
          businessDay: {
            is: {
              businessDate: {
                gte: periodStartsAt,
                lte: periodEndsAt,
              },
            },
          },
        },
        {
          businessDayId: null,
          createdAt: {
            gte: periodStartsAt,
            lte: periodEndsAt,
          },
        },
      ],
    };

    const parsed = parsePagination(query, {
      defaultPageSize: 50,
      maxPageSize: 100,
    });

    const [beforeAggregate, periodAggregate, periodCount] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({
        where: beforeWhere,
        _sum: { debitAmount: true, creditAmount: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: periodWhere,
        _sum: { debitAmount: true, creditAmount: true },
      }),
      this.prisma.ledgerEntry.count({ where: periodWhere }),
    ]);

    const resolved = resolvePaginationForTotal(parsed, periodCount, {
      emptyTotalPages: 0,
    });

    const periodEntries = await this.prisma.ledgerEntry.findMany({
      where: periodWhere,
      include: {
        businessDay: {
          select: { businessDate: true },
        },
        allocationsAsSource: {
          where: { outletId },
          include: {
            targetEntry: {
              select: {
                id: true,
                sourceReference: true,
                description: true,
              },
            },
          },
        },
        allocationsAsTarget: {
          where: { outletId },
          include: {
            sourceEntry: {
              select: {
                id: true,
                sourceReference: true,
                description: true,
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: resolved.skip,
      take: resolved.pageSize,
    });

    const openingSigned = D(beforeAggregate._sum.debitAmount ?? 0).sub(
      D(beforeAggregate._sum.creditAmount ?? 0),
    );

    let running = openingSigned;
    if (periodEntries.length && resolved.skip > 0) {
      const first = periodEntries[0];
      const previousPageAggregate = await this.prisma.ledgerEntry.aggregate({
        where: {
          AND: [
            periodWhere,
            {
              OR: [
                { createdAt: { lt: first.createdAt } },
                {
                  createdAt: first.createdAt,
                  id: { lt: first.id },
                },
              ],
            },
          ],
        },
        _sum: { debitAmount: true, creditAmount: true },
      });
      running = running
        .add(D(previousPageAggregate._sum.debitAmount ?? 0))
        .sub(D(previousPageAggregate._sum.creditAmount ?? 0));
    }

    const taxInvoiceIds = Array.from(
      new Set(
        periodEntries
          .map((row) => row.taxInvoiceId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const paymentReceiptIds = Array.from(
      new Set(
        periodEntries
          .map((row) => row.paymentReceiptId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const supplierBillIds = Array.from(
      new Set(
        periodEntries
          .filter((row) => row.sourceType === "SupplierBill")
          .map((row) => row.sourceId)
          .filter((value): value is string => Boolean(value)),
      ),
    );

    const [taxInvoices, paymentReceipts, supplierBills] = await Promise.all([
      taxInvoiceIds.length
        ? this.prisma.taxInvoice.findMany({
            where: { businessId, id: { in: taxInvoiceIds } },
            select: {
              id: true,
              invoiceCode: true,
              finalizedAt: true,
              fiscalYear: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      paymentReceiptIds.length
        ? this.prisma.paymentReceipt.findMany({
            where: { businessId, id: { in: paymentReceiptIds } },
            select: {
              id: true,
              receiptNumber: true,
              source: true,
              sourceReference: true,
              receivedAt: true,
            },
          })
        : Promise.resolve([]),
      supplierBillIds.length
        ? this.prisma.procurementSupplierBill.findMany({
            where: { businessId, id: { in: supplierBillIds } },
            select: {
              id: true,
              billNumber: true,
              vendorInvoiceNumber: true,
              invoiceDate: true,
              supplierId: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const invoiceMap = new Map<string, any>(
      (taxInvoices as any[]).map((row: any) => [row.id, row]),
    );
    const receiptMap = new Map<string, any>(
      (paymentReceipts as any[]).map((row: any) => [row.id, row]),
    );
    const supplierBillMap = new Map<string, any>(
      (supplierBills as any[]).map((row: any) => [row.id, row]),
    );

    const rows: any[] = [];
    if (!openingSigned.isZero() && resolved.page === 1) {
      const previous = fiscalYears.find(
        (row) => row.endsAt.getTime() < selected.startsAt.getTime(),
      );
      const customOpeningDate =
        requestedFrom && periodStartsAt.getTime() > selected.startsAt.getTime();
      const openingDisplay = this.displayAmounts(
        account.type,
        openingSigned.isNegative() ? D(0) : openingSigned.abs(),
        openingSigned.isNegative() ? openingSigned.abs() : D(0),
      );
      rows.push({
        id: `BF-${selected.id}-${account.id}`,
        accountId: account.id,
        direction: openingDisplay.debit.greaterThan(0) ? "Debit" : "Credit",
        kind: "OpeningBalance",
        sourceType: "Manual",
        sourceId: customOpeningDate ? null : previous?.id ?? null,
        sourceReference: customOpeningDate
          ? `B/F to ${requestedFrom}`
          : previous
            ? `B/F FY ${previous.name}`
            : "B/F",
        documentNumber: "B/F",
        documentType: "Balance Brought Forward",
        businessDate: periodStartsAt.toISOString(),
        createdAt: periodStartsAt.toISOString(),
        debitAmount: openingDisplay.debit.toFixed(2),
        creditAmount: openingDisplay.credit.toFixed(2),
        displayDebitAmount: openingDisplay.debit.toFixed(2),
        displayCreditAmount: openingDisplay.credit.toFixed(2),
        runningBalance: openingSigned.abs().toFixed(2),
        runningBalanceSide: this.balanceSide(account.type, openingSigned),
        description: customOpeningDate
          ? `Balance brought forward to ${requestedFrom}`
          : previous
            ? `Balance brought forward from FY ${previous.name}`
            : "Opening balance brought forward",
        isVirtualCarryForward: true,
        isVoided: false,
      });
    }

    for (const entry of periodEntries) {
      const invoice = entry.taxInvoiceId
        ? invoiceMap.get(entry.taxInvoiceId)
        : undefined;
      const receipt = entry.paymentReceiptId
        ? receiptMap.get(entry.paymentReceiptId)
        : undefined;
      const supplierBill =
        entry.sourceType === "SupplierBill" && entry.sourceId
          ? supplierBillMap.get(entry.sourceId)
          : undefined;
      const documentNumber =
        invoice?.invoiceCode ??
        supplierBill?.vendorInvoiceNumber ??
        receipt?.receiptNumber ??
        entry.sourceReference ??
        entry.sourceId ??
        entry.id;
      const documentType = invoice
        ? "Sales Invoice"
        : supplierBill
          ? "Supplier Bill"
          : receipt
            ? String(receipt.source).replace(/([a-z])([A-Z])/g, "$1 $2")
            : this.documentType(entry.kind, entry.sourceType);

      const display = this.displayAmounts(
        account.type,
        D(entry.debitAmount ?? 0),
        D(entry.creditAmount ?? 0),
      );
      running = running
        .add(D(entry.debitAmount ?? 0))
        .sub(D(entry.creditAmount ?? 0));

      rows.push({
        ...this.entryJson(entry),
        documentNumber,
        documentType,
        businessDate: (
          entry.businessDay?.businessDate ?? entry.createdAt
        ).toISOString(),
        debitAmount: display.debit.toFixed(2),
        creditAmount: display.credit.toFixed(2),
        displayDebitAmount: display.debit.toFixed(2),
        displayCreditAmount: display.credit.toFixed(2),
        runningBalance: running.abs().toFixed(2),
        runningBalanceSide: this.balanceSide(account.type, running),
        sourceDocument: {
          type: invoice
            ? "TAX_INVOICE"
            : supplierBill
              ? "PROCUREMENT_SUPPLIER_BILL"
              : receipt
                ? "PAYMENT_RECEIPT"
                : entry.sourceType,
          id:
            invoice?.id ??
            supplierBill?.id ??
            receipt?.id ??
            entry.sourceId ??
            null,
          number: documentNumber,
          internalNumber: supplierBill?.billNumber ?? null,
          fiscalYear: invoice?.fiscalYear?.name ?? null,
        },
      });
    }

    const periodDebitRaw = D(periodAggregate._sum.debitAmount ?? 0);
    const periodCreditRaw = D(periodAggregate._sum.creditAmount ?? 0);
    const periodDisplay = this.displayAmounts(
      account.type,
      periodDebitRaw,
      periodCreditRaw,
    );
    const closing = openingSigned.add(periodDebitRaw).sub(periodCreditRaw);

    return {
      authorityVersion: this.authorityVersion,
      account: this.serializeAccount({
        ...account,
        currentBalance,
      }),
      fiscalYears: selectableFiscalYears.map((row) => ({
        id: row.id,
        name: row.name,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        isActive: row.isActive,
      })),
      selectedFiscalYear: {
        id: selected.id,
        name: selected.name,
        startsAt: selected.startsAt.toISOString(),
        endsAt: selected.endsAt.toISOString(),
        isActive: selected.isActive,
      },
      filters: {
        fiscalYear: selected.name,
        from: requestedFrom || null,
        to: requestedTo || null,
        effectiveFrom: periodStartsAt.toISOString(),
        effectiveTo: periodEndsAt.toISOString(),
        customDateRange: Boolean(requestedFrom || requestedTo),
      },
      dateDisplayPolicy: "ENGLISH_AD",
      documentNumberPolicy:
        "FULL_SOURCE_DOCUMENT_NUMBER_EXACTLY_AS_ISSUED",
      carryForwardPolicy: requestedFrom
        ? "Derived one-line B/F equals the account balance immediately before the selected From date; earlier activity is not duplicated."
        : "Derived one-line B/F equals the previous fiscal-year closing balance; prior activity is not duplicated.",
      summary: {
        openingBalance: openingSigned.abs().toFixed(2),
        openingBalanceSide: this.balanceSide(account.type, openingSigned),
        periodDebit: periodDisplay.debit.toFixed(2),
        periodCredit: periodDisplay.credit.toFixed(2),
        closingBalance: closing.abs().toFixed(2),
        closingBalanceSide: this.balanceSide(account.type, closing),
      },
      entries: rows,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total: periodCount,
          itemCount: periodEntries.length,
        },
        { emptyTotalPages: 0 },
      ),
      carryForwardRowIncluded: !openingSigned.isZero() && resolved.page === 1,
      allocationStatus:
        "Bill-wise allocation remains preserved. Account Statement is financially read-only.",
    };
  }

  async sourceDocument(
    businessId: string,
    ledgerAccountId: string,
    entryId: string,
    outletId: string,
  ) {
    const account = await this.requireAccount(businessId, ledgerAccountId);
    const entry = await this.prisma.ledgerEntry.findFirst({
      where: {
        id: entryId,
        businessId,
        outletId,
        accountId: account.id,
      },
      include: {
        allocationsAsSource: {
          where: { outletId },
        },
        allocationsAsTarget: {
          where: { outletId },
        },
        businessDay: { select: { businessDate: true } },
      },
    });
    if (!entry) {
      throw new NotFoundException("Ledger statement source entry was not found.");
    }

    if (entry.taxInvoiceId) {
      const invoice = await this.prisma.taxInvoice.findFirst({
        where: {
          id: entry.taxInvoiceId,
          businessId,
          businessDay: {
            is: {
              outletId,
            },
          },
        },
        include: {
          fiscalYear: { select: { name: true } },
          items: {
            select: {
              id: true,
              itemName: true,
              quantity: true,
              unitPrice: true,
              totalPrice: true,
              taxableAmount: true,
              nonTaxableAmount: true,
              vatAmount: true,
            },
          },
        },
      });
      if (invoice) {
        return {
          authorityVersion: this.authorityVersion,
          authority: "Billing/Fiscal",
          type: "TAX_INVOICE",
          number: invoice.invoiceCode,
          internalId: invoice.id,
          status: invoice.status,
          issuedAt: invoice.finalizedAt.toISOString(),
          fiscalYear: invoice.fiscalYear?.name ?? null,
          partySnapshot: {
            name: invoice.customerName,
            phone: invoice.customerPhone,
            panOrVat: invoice.customerPanOrVat,
            address: invoice.customerAddress,
          },
          amounts: {
            subtotal: invoice.subtotal.toFixed(2),
            taxableAmount: invoice.taxableAmount.toFixed(2),
            nonTaxableAmount: invoice.nonTaxableAmount.toFixed(2),
            vatAmount: invoice.vatAmount.toFixed(2),
            discountAmount: invoice.discountAmount.toFixed(2),
            grandTotal: invoice.grandTotal.toFixed(2),
          },
          items: invoice.items.map((item) => ({
            ...item,
            unitPrice: item.unitPrice.toFixed(2),
            totalPrice: item.totalPrice.toFixed(2),
            taxableAmount: item.taxableAmount.toFixed(2),
            nonTaxableAmount: item.nonTaxableAmount.toFixed(2),
            vatAmount: item.vatAmount.toFixed(2),
          })),
          ledgerEntry: this.entryJson(entry),
          immutableSource: true,
        };
      }
    }

    if (entry.sourceType === LedgerSourceType.SupplierBill && entry.sourceId) {
      const bill = await this.prisma.procurementSupplierBill.findFirst({
        where: { id: entry.sourceId, businessId, outletId },
        include: {
          supplier: {
            include: { procurementProfile: true },
          },
          lines: {
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          },
        },
      });
      if (bill) {
        return {
          authorityVersion: this.authorityVersion,
          authority: "Procurement",
          type: "PROCUREMENT_SUPPLIER_BILL",
          number: bill.vendorInvoiceNumber,
          internalNumber: bill.billNumber,
          internalId: bill.id,
          status: bill.status,
          issuedAt: bill.invoiceDate.toISOString(),
          dueDate: bill.dueDate?.toISOString() ?? null,
          partySnapshot: {
            id: bill.supplier.id,
            name: bill.supplier.name,
            phone: bill.supplier.phone,
            email: bill.supplier.email,
            address: bill.supplier.address,
            vendorCode: bill.supplier.procurementProfile?.vendorCode ?? null,
            panOrVat:
              bill.supplier.procurementProfile?.taxRegistrationNumber ?? null,
          },
          amounts: {
            subtotal: bill.subtotal.toFixed(2),
            taxableAmount: bill.taxableAmount.toFixed(2),
            nonTaxableAmount: bill.nonTaxableAmount.toFixed(2),
            vatAmount: bill.taxAmount.toFixed(2),
            grandTotal: bill.totalAmount.toFixed(2),
          },
          items: bill.lines.map((line) => ({
            id: line.id,
            description: line.description,
            quantity: line.billedQuantity.toFixed(6),
            unitCost: line.unitCost.toFixed(6),
            netAmount: line.netAmount.toFixed(2),
            taxableAmount: line.taxableAmount.toFixed(2),
            nonTaxableAmount: line.nonTaxableAmount.toFixed(2),
            vatAmount: line.taxAmount.toFixed(2),
            grossAmount: line.grossAmount.toFixed(2),
          })),
          ledgerEntry: this.entryJson(entry),
          immutableSource: true,
        };
      }
    }

    if (entry.paymentReceiptId) {
      const receipt = await this.prisma.paymentReceipt.findFirst({
        where: { id: entry.paymentReceiptId, businessId, outletId },
      });
      if (receipt) {
        return {
          authorityVersion: this.authorityVersion,
          authority: "Payments",
          type: "PAYMENT_RECEIPT",
          number: receipt.receiptNumber,
          internalId: receipt.id,
          status: receipt.status,
          issuedAt: receipt.receivedAt.toISOString(),
          partySnapshot: {
            accountId: receipt.accountId,
            accountName: receipt.accountName,
          },
          amounts: {
            amount: receipt.amount.toFixed(2),
            receivedAmount: receipt.receivedAmount?.toFixed(2) ?? null,
            changeReturn: receipt.changeReturn?.toFixed(2) ?? null,
          },
          payment: {
            method: receipt.method,
            source: receipt.source,
            sourceReference: receipt.sourceReference,
            referenceNumber: receipt.referenceNumber,
            provider: receipt.provider,
            bankName: receipt.bankName,
            receivedByName: receipt.receivedByName,
          },
          ledgerEntry: this.entryJson(entry),
          immutableSource: true,
        };
      }
    }

    return {
      authorityVersion: this.authorityVersion,
      authority: "Ledger",
      type: entry.sourceType,
      number: entry.sourceReference ?? entry.sourceId ?? entry.id,
      internalId: entry.sourceId ?? entry.id,
      status: entry.isVoided ? "VOIDED" : "ACTIVE",
      issuedAt: (entry.businessDay?.businessDate ?? entry.createdAt).toISOString(),
      description: entry.description,
      ledgerEntry: this.entryJson(entry),
      immutableSource: false,
    };
  }

  private async requireAccount(businessId: string, id: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { businessId, id },
    });
    if (!account) throw new NotFoundException("Ledger account not found.");
    return account;
  }

  private async loadCanonicalIdentity(
    businessId: string,
    identityType: PartyLedgerIdentityType,
    sourceEntityId: string,
  ): Promise<Record<string, any> | null> {
    if (identityType === PartyLedgerIdentityType.CUSTOMER) {
      const row = await this.prisma.customer.findFirst({
        where: { businessId, id: sourceEntityId },
      });
      return row
        ? {
            authority: "Customer",
            id: row.id,
            code: `CUS-${String(row.customerNumber).padStart(6, "0")}`,
            name: row.displayName,
            phone: row.phone,
            email: row.email,
            panOrVat: row.panOrVat,
            address: row.address,
            status: row.status,
            canonicalVersion: row.updatedAt.toISOString(),
          }
        : null;
    }

    if (identityType === PartyLedgerIdentityType.SUPPLIER) {
      const row = await this.prisma.inventorySupplier.findFirst({
        where: { businessId, id: sourceEntityId },
        include: { procurementProfile: true },
      });
      return row
        ? {
            authority: "InventorySupplier+ProcurementVendorProfile",
            id: row.id,
            code: row.procurementProfile?.vendorCode ?? `SUP-${row.id.slice(-6)}`,
            name: row.name,
            phone: row.phone,
            email: row.email,
            panOrVat: row.procurementProfile?.taxRegistrationNumber ?? null,
            address: row.address,
            contactPerson: row.procurementProfile?.contactPerson ?? null,
            paymentTermDays: row.procurementProfile?.paymentTermDays ?? 0,
            creditLimit: row.procurementProfile?.creditLimit?.toFixed(2) ?? "0.00",
            status:
              row.procurementProfile?.status ??
              (row.isActive ? "ACTIVE" : "INACTIVE"),
            canonicalVersion: row.procurementProfile?.version ?? null,
            vendorProfileId: row.procurementProfile?.id ?? null,
          }
        : null;
    }

    if (identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE) {
      const row = await this.prisma.workforceEmployee.findFirst({
        where: { businessId, id: sourceEntityId },
      });
      return row
        ? {
            authority: "WorkforceEmployee",
            id: row.id,
            code: row.employeeNumber,
            name: row.fullName,
            phone: row.phone,
            email: row.email,
            panOrVat: row.statutoryPan,
            address: null,
            status: row.status,
            department: row.department,
            designation: row.designation,
            canonicalVersion: row.version,
          }
        : null;
    }
    if (identityType === PartyLedgerIdentityType.OTHER_EXTERNAL) {
      const row = await this.prisma.ledgerAccount.findFirst({
        where: { businessId, id: sourceEntityId },
      });
      return row ? this.ledgerNativeIdentity(row) : null;
    }
    return null;
  }

  private openAccountType(value: unknown) {
    const normalized = this.clean(value).toUpperCase();
    if (normalized === "CUSTOMER") return LedgerAccountType.Customer;
    if (normalized === "WORKFORCE_EMPLOYEE" || normalized === "STAFF") {
      return LedgerAccountType.Staff;
    }
    if (normalized === "OTHER_EXTERNAL" || normalized === "OTHER") {
      return LedgerAccountType.Other;
    }
    if (normalized === "SUPPLIER") {
      throw new BadRequestException(
        "Supplier accounts must originate from Procurement supplier onboarding.",
      );
    }
    throw new BadRequestException(
      "Account type must be CUSTOMER, WORKFORCE_EMPLOYEE, or OTHER_EXTERNAL.",
    );
  }

  private async uniqueAccountCodeInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: LedgerAccountType,
    canonicalCode: string,
  ) {
    const prefix =
      type === LedgerAccountType.Customer
        ? "CUS"
        : type === LedgerAccountType.Supplier
          ? "SUP"
          : type === LedgerAccountType.Staff
            ? "STF"
            : "OTH";
    const safe = canonicalCode
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(-24);
    const base = safe.startsWith(`${prefix}-`) ? safe : `${prefix}-${safe}`;
    for (let index = 0; index < 50; index += 1) {
      const candidate = index === 0 ? base : `${base}-${index + 1}`;
      const exists = await tx.ledgerAccount.findFirst({
        where: { businessId, code: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    throw new ConflictException(
      "Could not allocate a unique Ledger account code.",
    );
  }

  private async nextLedgerNativeCode(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: LedgerAccountType,
  ) {
    const prefix = type === LedgerAccountType.Staff ? "STF" : "OTH";
    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${`ledger:native-code:${businessId}:${prefix}`}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
    const rows = await tx.ledgerAccount.findMany({
      where: {
        businessId,
        code: { startsWith: `${prefix}-` },
      },
      select: { code: true },
      orderBy: { code: "desc" },
      take: 200,
    });
    let max = 0;
    for (const row of rows) {
      const match = new RegExp(`^${prefix}-(\\d+)$`).exec(row.code);
      if (!match) continue;
      max = Math.max(max, Number(match[1]) || 0);
    }
    return `${prefix}-${String(max + 1).padStart(6, "0")}`;
  }

  private ledgerNativeIdentity(account: any) {
    return {
      authority: "LedgerAccount",
      ledgerNative: true,
      id: account.id,
      code: account.code,
      name: account.name,
      phone: account.phone ?? null,
      email: account.email ?? null,
      panOrVat: account.panOrVat ?? null,
      address: account.address ?? null,
      contactPerson: account.contactPerson ?? null,
      status: account.status,
      canonicalVersion: account.version,
    };
  }

  private accountType(identityType: PartyLedgerIdentityType) {
    if (identityType === PartyLedgerIdentityType.CUSTOMER) {
      return LedgerAccountType.Customer;
    }
    if (identityType === PartyLedgerIdentityType.SUPPLIER) {
      return LedgerAccountType.Supplier;
    }
    if (identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE) {
      return LedgerAccountType.Staff;
    }
    throw new BadRequestException("Unsupported professional Ledger identity type.");
  }

  private identityType(value: unknown): PartyLedgerIdentityType {
    const normalized = this.clean(value).toUpperCase() as ProfessionalLedgerIdentityType;
    if (normalized === "CUSTOMER") return PartyLedgerIdentityType.CUSTOMER;
    if (normalized === "SUPPLIER") return PartyLedgerIdentityType.SUPPLIER;
    if (normalized === "WORKFORCE_EMPLOYEE") {
      return PartyLedgerIdentityType.WORKFORCE_EMPLOYEE;
    }
    throw new BadRequestException(
      "Identity type must be CUSTOMER, SUPPLIER, or WORKFORCE_EMPLOYEE.",
    );
  }

  private canonicalLedgerStatus(status: unknown) {
    const value = this.clean(status).toUpperCase();
    if (value === "ON_HOLD") return LedgerAccountStatus.Blocked;
    if (["ARCHIVED", "INACTIVE", "TERMINATED", "MERGED"].includes(value)) {
      return LedgerAccountStatus.Inactive;
    }
    return LedgerAccountStatus.Active;
  }

  private async uniqueAccountCode(
    businessId: string,
    type: LedgerAccountType,
    canonicalCode: string,
  ) {
    const prefix =
      type === LedgerAccountType.Customer
        ? "CUS"
        : type === LedgerAccountType.Supplier
          ? "SUP"
          : "STF";
    const safe = canonicalCode
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(-24);
    const base = safe.startsWith(`${prefix}-`) ? safe : `${prefix}-${safe}`;
    for (let index = 0; index < 20; index += 1) {
      const candidate = index === 0 ? base : `${base}-${index + 1}`;
      const exists = await this.prisma.ledgerAccount.findFirst({
        where: { businessId, code: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    throw new ConflictException("Could not allocate a unique Ledger account code.");
  }

  private displayAmounts(
    type: LedgerAccountType,
    debit: Prisma.Decimal,
    credit: Prisma.Decimal,
  ) {
    return type === LedgerAccountType.Supplier
      ? { debit: credit, credit: debit }
      : { debit, credit };
  }

  private balanceSide(type: LedgerAccountType, signed: Prisma.Decimal) {
    if (signed.isZero()) return "ZERO";
    if (type === LedgerAccountType.Supplier) {
      return signed.greaterThan(0) ? "CREDIT" : "DEBIT";
    }
    return signed.greaterThan(0) ? "DEBIT" : "CREDIT";
  }

  private documentType(kind: unknown, sourceType: unknown) {
    const k = this.clean(kind);
    if (k === "CreditSale") return "Sales Invoice";
    if (k === "DueCollection") return "Receipt";
    if (k === "SupplierPurchase") return "Supplier Bill";
    if (k === "SupplierPayment") return "Payment Voucher";
    if (k === "OpeningBalance") return "Opening Balance";
    if (k === "CreditNote") return "Credit Note";
    if (k === "SalesReturn") return "Sales Return";
    return this.clean(sourceType).replace(/([a-z])([A-Z])/g, "$1 $2") || "Ledger Entry";
  }

  private entryJson(entry: any) {
    const allocationsAsSource = Array.isArray(entry.allocationsAsSource)
      ? entry.allocationsAsSource.map((allocation: any) => ({
          ...allocation,
          amount: D(allocation.amount).toFixed(2),
        }))
      : [];
    const allocationsAsTarget = Array.isArray(entry.allocationsAsTarget)
      ? entry.allocationsAsTarget.map((allocation: any) => ({
          ...allocation,
          amount: D(allocation.amount).toFixed(2),
        }))
      : [];
    return {
      id: entry.id,
      businessId: entry.businessId,
      businessDayId: entry.businessDayId,
      accountId: entry.accountId,
      direction: entry.direction,
      kind: entry.kind,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      sourceReference: entry.sourceReference,
      dueDate: entry.dueDate,
      paymentMethod: entry.paymentMethod,
      handledByName: entry.handledByName,
      paymentReceiptId: entry.paymentReceiptId,
      taxInvoiceId: entry.taxInvoiceId,
      orderId: entry.orderId,
      description: entry.description,
      note: entry.note,
      allocationsAsSource,
      allocationsAsTarget,
      allocations: allocationsAsSource.map((allocation: any) => ({
        id: allocation.id,
        paymentEntryId: allocation.sourceEntryId,
        sourceEntryId: allocation.sourceEntryId,
        targetEntryId: allocation.targetEntryId,
        targetReference:
          allocation.targetEntry?.sourceReference ??
          allocation.targetEntry?.description ??
          allocation.targetEntryId,
        appliedAmount: D(allocation.amount).toFixed(2),
        amount: D(allocation.amount).toFixed(2),
        note: allocation.note ?? null,
        createdAt: allocation.createdAt,
      })),
      isVoided: entry.isVoided,
      voidReason: entry.voidReason,
      voidedAt: entry.voidedAt,
      voidedById: entry.voidedById,
      voidedByName: entry.voidedByName,
      createdById: entry.createdById,
      createdByName: entry.createdByName,
      createdAt: entry.createdAt,
    };
  }

  private serializeAccount(account: any) {
    return {
      ...account,
      creditLimit: D(account.creditLimit).toFixed(2),
      openingBalance: D(account.openingBalance).toFixed(2),
      currentBalance: D(account.currentBalance).toFixed(2),
    };
  }

  private accountJson(account: any) {
    return this.json(this.serializeAccount(account));
  }

  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(
      JSON.stringify(value, (_key, nested) => {
        if (nested instanceof Prisma.Decimal) return nested.toFixed();
        if (nested instanceof Date) return nested.toISOString();
        return nested;
      }),
    ) as Prisma.InputJsonValue;
  }

  private startOfDay(value: Date = new Date()) {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
  }

  private agingBucket(value?: Date | null) {
    if (!value) return "No due date";
    const today = this.startOfDay();
    const due = this.startOfDay(value);
    const days = Math.floor((today.getTime() - due.getTime()) / 86_400_000);
    if (days <= 0) return "Current";
    if (days <= 30) return "1-30";
    if (days <= 60) return "31-60";
    if (days <= 90) return "61-90";
    return "90+";
  }

  private normalizePhone(value: unknown) {
    const clean = this.clean(value).replace(/\D/g, "");
    return clean || null;
  }

  private normalizeEmail(value: unknown) {
    const clean = this.clean(value).toLowerCase();
    return clean || null;
  }

  private normalizeName(value: unknown) {
    return this.clean(value).toLowerCase().replace(/\s+/g, " ");
  }

  private email(value: unknown) {
    const clean = this.clean(value).toLowerCase();
    if (!clean) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      throw new BadRequestException("Email address is invalid.");
    }
    return clean;
  }

  private customerReceivablePartyKind(value: unknown) {
    const normalized = this.clean(value || "INDIVIDUAL").toUpperCase();
    if (normalized === "INDIVIDUAL") {
      return CustomerReceivablePartyKind.INDIVIDUAL;
    }
    if (normalized === "COMPANY") {
      return CustomerReceivablePartyKind.COMPANY;
    }
    throw new BadRequestException(
      "Customer receivable party kind must be INDIVIDUAL or COMPANY.",
    );
  }

  private taxRegistrationType(value: unknown, staffOnlyPan = false) {
    const normalized = this.clean(value || "NONE").toUpperCase();
    if (normalized === "PAN") return LedgerTaxRegistrationType.PAN;
    if (normalized === "VAT" && !staffOnlyPan) return LedgerTaxRegistrationType.VAT;
    if (normalized === "NONE") return LedgerTaxRegistrationType.NONE;
    throw new BadRequestException(
      staffOnlyPan
        ? "Staff tax registration must be NONE or PAN."
        : "Tax registration must be NONE, PAN, or VAT.",
    );
  }

  private money(value: unknown) {
    let parsed: number;
    try {
      parsed = financialCurrencyNumber(value);
    } catch {
      throw new BadRequestException("Amount must be zero or greater.");
    }
    if (parsed < 0) {
      throw new BadRequestException("Amount must be zero or greater.");
    }
    return parsed;
  }

  private nonNegativeInt(value: unknown, label: string) {
    const parsed = Number(value ?? 0);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 3650) {
      throw new BadRequestException(`${label} must be a non-negative whole number.`);
    }
    return parsed;
  }

  private positiveInt(value: unknown, label: string) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException(`${label} is required.`);
    }
    return parsed;
  }

  private optionalPositiveInt(value: unknown) {
    if (value === undefined || value === null || this.clean(value) === "") {
      return undefined;
    }
    return this.positiveInt(value, "Expected canonical version");
  }

  private reason(value: unknown) {
    const reason = this.clean(value);
    if (reason.length < 5) {
      throw new BadRequestException(
        "An audit reason of at least 5 characters is required.",
      );
    }
    return reason;
  }

  private required(value: unknown, label: string) {
    const clean = this.clean(value);
    if (!clean) throw new BadRequestException(`${label} is required.`);
    return clean;
  }

  private nullable(value: unknown) {
    const clean = this.clean(value);
    return clean || null;
  }

  private upperNullable(value: unknown) {
    const clean = this.clean(value).toUpperCase();
    return clean || null;
  }

  private clean(value: unknown) {
    return String(value ?? "").trim();
  }
}

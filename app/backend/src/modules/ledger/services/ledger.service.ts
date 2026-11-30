import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashMovementDirection,
  CashSessionStatus,
  CustomerReceivablePartyKind,
  FinanceAccountClass,
  FinanceBankAccountStatus,
  FinanceCashFlowClass,
  FinanceNormalBalance,
  LedgerAccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerEntryKind,
  LedgerSourceType,
  PaymentChannel,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentSource,
  PaymentStatus,
  PartyLedgerIdentityType,
  PlatformModuleKey,
  OutletStatus,
  ProcurementSupplierBillStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from '../../../common/utils/pagination.util';
import { calculateCanonicalCashTotals } from '../../../common/utils/cash-authority.util';
import {
  financialCurrencyNumber,
  roundFinancialCurrency,
} from '../../../common/utils/financial-money-authority.util';
import { FinanceOperationalBridgeService } from '../../finance/services/finance-operational-bridge.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import { FINANCE_ACCOUNT_ROLES } from '../../finance/constants/finance-foundation.constants';
import {
  CollectLedgerPaymentDto,
  CreateLedgerAccountDto,
  CustomerAdvanceAllocationDto,
  CustomerAdvanceReceiptDto,
  LedgerFollowUpDto,
  LedgerLogsQueryDto,
  ManualLedgerAdjustmentDto,
  ReverseCustomerAdvanceAllocationDto,
  ReceivableWriteOffDecisionDto,
  ReceivableWriteOffRequestDto,
  ReceivableWriteOffReversalDto,
  ReverseSupplierAdvanceAllocationDto,
  SupplierAdvanceAllocationDto,
  SupplierAdvanceReceiptDto,
  SupplierPaymentDto,
  UpdateLedgerAccountDto,
  VoidLedgerEntryDto,
} from '../dto/ledger.dto';
import {
  LedgerAccountsRegisterQueryDto,
  LedgerAgingBucket,
  LedgerBalanceState,
  LedgerQuickFilter,
  LedgerRegisterSort,
  LedgerRegisterStatus,
  LedgerTaxRegistrationFilter,
} from '../dto/ledger-register-query.dto';
@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financeBridge: FinanceOperationalBridgeService,
    private readonly staffPermission: StaffPermissionService,
  ) {}
  private clean(value: unknown, fallback = '') {
    return String(value ?? '').trim() || fallback;
  }
  private jsonObject(value: unknown): Record<string, unknown> {
    if (!value || Array.isArray(value) || typeof value !== 'object') {
      return {};
    }
    return value as Record<string, unknown>;
  }

  private async requireOperationalOutlet(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    permission: string,
  ) {
    const outletId = this.clean(requestedOutletId);
    if (!outletId) {
      throw new BadRequestException({
        code: 'LEDGER_CURRENT_OUTLET_REQUIRED',
        message:
          'Select an authorized outlet in Work Context before using operational Ledger actions.',
      });
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
        status: OutletStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!outlet) {
      throw new ForbiddenException({
        code: 'LEDGER_OUTLET_CONTEXT_FORBIDDEN',
        message:
          'The selected Ledger outlet is not active for this business.',
      });
    }

    await this.staffPermission.require(
      {
        userId,
        role: userRole,
        businessId,
      },
      permission,
      businessId,
      outlet.id,
    );

    const moduleSetting = await this.prisma.outletModuleSetting.findFirst({
      where: {
        businessId,
        outletId: outlet.id,
        moduleKey: PlatformModuleKey.LEDGER,
      },
      select: { isEnabled: true },
    });
    if (moduleSetting && !moduleSetting.isEnabled) {
      throw new ForbiddenException({
        code: 'LEDGER_OUTLET_MODULE_DISABLED',
        message:
          'Ledger is disabled for the selected Work Context outlet.',
      });
    }

    return outlet.id;
  }

  async requireReadOutlet(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
  ) {
    return this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.view',
    );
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

  private async withOutletBalances(
    businessId: string,
    outletId: string,
    accounts: any[],
  ) {
    const balances = await this.outletBalanceMap(
      businessId,
      outletId,
      accounts.map((account) => account.id),
    );

    return accounts.map((account) => ({
      ...account,
      currentBalance: balances.get(account.id) ?? this.toDecimal(0),
    }));
  }


  private async requireTrustedIntegrationOutlet(
    businessId: string,
    requestedOutletId: string,
  ) {
    const outletId = this.clean(requestedOutletId);
    if (!outletId) {
      throw new BadRequestException({
        code: 'LEDGER_INTEGRATION_OUTLET_REQUIRED',
        message: 'Trusted Ledger integration requires an explicit source outlet.',
      });
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
      },
      select: { id: true },
    });

    if (!outlet) {
      throw new ForbiddenException({
        code: 'LEDGER_INTEGRATION_OUTLET_FORBIDDEN',
        message: 'Trusted Ledger integration outlet does not belong to this business.',
      });
    }

    return outlet.id;
  }

  private async getOutletAccountStateTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    accountId: string,
  ) {
    const unique = {
      businessId,
      outletId,
      accountId,
    };
    return tx.ledgerAccountOutletState.upsert({
      where: {
        businessId_outletId_accountId: unique,
      },
      create: {
        ...unique,
        currentBalance: this.toDecimal(0),
      },
      update: {},
    });
  }

  private async getOutletAccountBalanceTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    accountId: string,
  ) {
    const state = await this.getOutletAccountStateTx(
      tx,
      businessId,
      outletId,
      accountId,
    );
    return this.toNumber(state.currentBalance);
  }
  private async resolveReceivedTenderAcceptanceProfile(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    method: PaymentMethod,
    requestedProfileId: unknown,
  ) {
    if (
      method !== PaymentMethod.DigitalPayment &&
      method !== PaymentMethod.Card
    ) {
      return null;
    }

    const acceptanceProfileId = this.clean(requestedProfileId);
    const methodLabel =
      method === PaymentMethod.DigitalPayment ? 'E-Wallet' : 'Card';
    if (!acceptanceProfileId) {
      throw new BadRequestException(
        `${methodLabel} requires a configured acceptance profile`,
      );
    }

    const settings = await tx.outletModuleSetting.findMany({
      where: {
        businessId,
        outletId,
        moduleKey: PlatformModuleKey.PAYMENTS,
        isEnabled: true,
      },
      select: {
        config: true,
      },
    });

    for (const setting of settings) {
      const root = this.jsonObject(setting.config);
      const paymentConfiguration = this.jsonObject(
        root.paymentConfiguration,
      );
      const enabledMethods = Array.isArray(
        paymentConfiguration.enabledMethods,
      )
        ? paymentConfiguration.enabledMethods.map((value) =>
            this.clean(value),
          )
        : [];
      if (!enabledMethods.includes(String(method))) continue;

      const profileRows =
        method === PaymentMethod.DigitalPayment
          ? paymentConfiguration.digitalProviders
          : paymentConfiguration.cardTerminalProfiles;
      const profiles = Array.isArray(profileRows) ? profileRows : [];

      for (const item of profiles) {
        const row = this.jsonObject(item);
        if (
          this.clean(row.id) !== acceptanceProfileId ||
          row.enabled === false
        ) {
          continue;
        }

        if (method === PaymentMethod.DigitalPayment) {
          const provider = this.clean(row.provider);
          if (!provider) continue;
          return {
            acceptanceProfileId,
            provider,
            bankName: '',
            terminalReference: '',
            merchantReference: this.clean(row.merchantReference),
          };
        }

        const label = this.clean(row.label);
        const acquirer = this.clean(row.acquirer);
        if (!label || !acquirer) continue;
        return {
          acceptanceProfileId,
          provider: acquirer,
          bankName: acquirer,
          terminalReference:
            this.clean(row.terminalReference) || label,
          merchantReference: this.clean(row.merchantReference),
        };
      }
    }

    throw new BadRequestException(
      `${methodLabel} acceptance profile is not enabled in current payment settings`,
    );
  }
  private toNumber(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  private parseMoney(
    value: unknown,
    label: string,
    options?: { allowZero?: boolean },
  ) {
    let rounded: number;
    try {
      rounded = financialCurrencyNumber(value);
    } catch {
      throw new BadRequestException(`${label} must be a valid number`);
    }
    const allowZero = options?.allowZero ?? true;
    if (rounded < 0 || (!allowZero && rounded <= 0)) {
      throw new BadRequestException(
        allowZero
          ? `${label} cannot be negative`
          : `${label} must be greater than 0`,
      );
    }
    return rounded;
  }
  private toDecimal(value: number) {
    return roundFinancialCurrency(value);
  }
  private roundMoney(value: number) {
    return financialCurrencyNumber(value);
  }
  private parseOptionalDate(value: unknown, label: string) {
    const cleanValue = this.clean(value);
    if (!cleanValue) return null;
    const parsed = new Date(cleanValue);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} must be a valid date`);
    }
    return parsed;
  }
  private async getUserName(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    return user?.name || user?.email || 'Softzeno User';
  }
  private async getUserIdentity(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true, role: true },
    });
    return {
      name: user?.name || user?.email || 'Softzeno User',
      role: user?.role ?? null,
    };
  }
  private normalizeAccountType(value: unknown) {
    const type = this.clean(value);
    if (type === 'Customer') return LedgerAccountType.Customer;
    if (type === 'Supplier') return LedgerAccountType.Supplier;
    if (type === 'Staff') return LedgerAccountType.Staff;
    if (type === 'Owner') return LedgerAccountType.Owner;
    if (type === 'Other') return LedgerAccountType.Other;
    throw new BadRequestException('Invalid ledger account type');
  }
  private normalizeAccountStatus(value: unknown) {
    const status = this.clean(value);
    if (status === 'Active') return LedgerAccountStatus.Active;
    if (status === 'Inactive') return LedgerAccountStatus.Inactive;
    if (status === 'Blocked') return LedgerAccountStatus.Blocked;
    if (status === 'Archived') return LedgerAccountStatus.Archived;
    throw new BadRequestException('Invalid ledger account status');
  }
  private normalizeDirection(value: unknown) {
    const direction = this.clean(value);
    if (direction === 'Debit') return LedgerEntryDirection.Debit;
    if (direction === 'Credit') return LedgerEntryDirection.Credit;
    throw new BadRequestException('Invalid ledger direction');
  }
  private normalizePaymentMethod(value: unknown) {
    const method = this.clean(value);
    if (method === 'Cash') return PaymentMethod.Cash;
    if (method === 'BankTransfer') return PaymentMethod.BankTransfer;
    if (method === 'Cheque') return PaymentMethod.Cheque;
    throw new BadRequestException(
      'Invalid supplier payment method. Use Cash, Bank Transfer, or Cheque.',
    );
  }
  private supplierOutboundChannel(method: PaymentMethod) {
    if (method === PaymentMethod.Cash) return PaymentChannel.CashDrawer;
    if (method === PaymentMethod.BankTransfer) {
      return PaymentChannel.ManualBankTransfer;
    }
    if (method === PaymentMethod.Cheque) return PaymentChannel.Cheque;
    throw new BadRequestException('Unsupported supplier outbound payment channel');
  }
  private async resolveSupplierOutboundEvidence(
    tx: Prisma.TransactionClient,
    businessId: string,
    method: PaymentMethod,
    body: SupplierPaymentDto | SupplierAdvanceReceiptDto,
  ) {
    const referenceNumber = this.clean(body.referenceNumber);
    const bankAccountId = this.clean(body.bankAccountId);
    const chequeDate =
      method === PaymentMethod.Cheque
        ? this.parseOptionalDate(body.chequeDate, 'Cheque date')
        : null;

    if (method !== PaymentMethod.Cash && !referenceNumber) {
      throw new BadRequestException(
        method === PaymentMethod.Cheque
          ? 'Cheque number is required'
          : 'Bank Transfer reference number is required',
      );
    }

    let sourceBank:
      | {
          id: string;
          bankName: string;
          accountName: string;
          accountNumber: string | null;
          branchName: string | null;
        }
      | null = null;

    if (
      method === PaymentMethod.BankTransfer ||
      method === PaymentMethod.Cheque
    ) {
      if (!bankAccountId) {
        throw new BadRequestException(
          'Select the exact Finance Banking Profile used to pay this supplier',
        );
      }

      sourceBank = await tx.financeBankAccount.findFirst({
        where: {
          id: bankAccountId,
          businessId,
          status: FinanceBankAccountStatus.ACTIVE,
        },
        select: {
          id: true,
          bankName: true,
          accountName: true,
          accountNumber: true,
          branchName: true,
        },
      });

      if (!sourceBank) {
        throw new BadRequestException(
          'Selected Finance Banking Profile is not active for this business',
        );
      }
    }

    if (method === PaymentMethod.Cheque && !chequeDate) {
      throw new BadRequestException('Cheque date is required');
    }

    return {
      referenceNumber,
      bankAccountId: sourceBank?.id ?? null,
      bankName: sourceBank?.bankName ?? null,
      chequeDate,
      chequeBranchName: sourceBank?.branchName ?? null,
      channel: this.supplierOutboundChannel(method),
      sourceBankLabel: sourceBank
        ? [sourceBank.bankName, sourceBank.accountName]
            .filter(Boolean)
            .join(' · ')
        : null,
    };
  }
  private normalizeReceivedTenderMethod(value: unknown) {
    const method = this.clean(value);
    if (method === 'Cash') return PaymentMethod.Cash;
    if (method === 'Card') return PaymentMethod.Card;
    if (method === 'DigitalPayment') return PaymentMethod.DigitalPayment;
    if (method === 'BankTransfer') return PaymentMethod.BankTransfer;
    if (method === 'Cheque') return PaymentMethod.Cheque;
    throw new BadRequestException('Invalid received-tender payment method');
  }
  private receivedTenderRequiresReference(method: PaymentMethod) {
    return method !== PaymentMethod.Cash;
  }
  private initialReceivedTenderSettlementStatus(method: PaymentMethod) {
    return method === PaymentMethod.Card ||
      method === PaymentMethod.DigitalPayment ||
      method === PaymentMethod.Cheque
      ? PaymentSettlementStatus.Pending
      : PaymentSettlementStatus.NotRequired;
  }
  private receivedTenderChannel(
    method: PaymentMethod,
    requestedChannel: unknown,
  ): PaymentChannel {
    if (method === PaymentMethod.Cash) return PaymentChannel.CashDrawer;
    if (method === PaymentMethod.Card) return PaymentChannel.CardTerminal;
    if (method === PaymentMethod.BankTransfer) {
      return PaymentChannel.ManualBankTransfer;
    }
    if (method === PaymentMethod.Cheque) return PaymentChannel.Cheque;

    const channel = this.clean(requestedChannel);
    if (channel && channel !== 'Wallet') {
      throw new BadRequestException(
        'E-Wallet payment channel must be Wallet',
      );
    }
    return PaymentChannel.Wallet;
  }
  private async resolveReceivedTenderEvidence(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    method: PaymentMethod,
    body: CollectLedgerPaymentDto | CustomerAdvanceReceiptDto,
  ) {
    const referenceNumber = this.clean(body.referenceNumber);
    let provider = this.clean(body.provider);
    let bankName = this.clean(body.bankName);
    let terminalReference = this.clean(body.terminalReference);
    const bankAccountId = this.clean(body.bankAccountId);
    let acceptanceProfileId = '';
    let merchantReference = '';
    const chequeBranchName = this.clean(body.chequeBranchName);
    const chequeDate =
      method === PaymentMethod.Cheque
        ? this.parseOptionalDate(body.chequeDate, 'Cheque date')
        : null;

    const configuredProfile =
      await this.resolveReceivedTenderAcceptanceProfile(
        tx,
        businessId,
        outletId,
        method,
        body.acceptanceProfileId,
      );
    if (configuredProfile) {
      acceptanceProfileId = configuredProfile.acceptanceProfileId;
      merchantReference = configuredProfile.merchantReference;
      provider = configuredProfile.provider;
      if (method === PaymentMethod.Card) {
        bankName = configuredProfile.bankName;
        terminalReference = configuredProfile.terminalReference;
      }
    }

    if (this.receivedTenderRequiresReference(method) && !referenceNumber) {
      const methodLabel =
        method === PaymentMethod.DigitalPayment
          ? 'E-Wallet'
          : method === PaymentMethod.BankTransfer
            ? 'Bank Transfer'
            : String(method);
      throw new BadRequestException(`${methodLabel} reference number is required`);
    }

    if (method === PaymentMethod.DigitalPayment && !provider) {
      throw new BadRequestException('E-Wallet provider is required');
    }

    let canonicalBankAccountId: string | null = null;
    if (method === PaymentMethod.BankTransfer) {
      if (!bankAccountId) {
        throw new BadRequestException(
          'Bank Transfer requires the exact Finance Banking Profile that received the money',
        );
      }
      const bankAccount = await tx.financeBankAccount.findFirst({
        where: {
          id: bankAccountId,
          businessId,
          status: FinanceBankAccountStatus.ACTIVE,
        },
        select: {
          id: true,
          bankName: true,
          accountName: true,
          accountNumber: true,
        },
      });
      if (!bankAccount) {
        throw new BadRequestException(
          'Selected Finance Banking Profile is not active for this business',
        );
      }
      canonicalBankAccountId = bankAccount.id;
      bankName = bankAccount.bankName;
    }

    if (method === PaymentMethod.Cheque) {
      if (!bankName) {
        throw new BadRequestException('Cheque bank name is required');
      }
      if (!chequeBranchName) {
        throw new BadRequestException('Cheque branch name is required');
      }
      if (!chequeDate) {
        throw new BadRequestException('Cheque date is required');
      }
    }

    return {
      referenceNumber,
      provider,
      bankName,
      acceptanceProfileId,
      merchantReference,
      terminalReference,
      bankAccountId: canonicalBankAccountId,
      chequeBranchName,
      chequeDate,
      channel: this.receivedTenderChannel(method, body.channel),
    };
  }
  private serializeDecimal(value: unknown) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'object' && 'toString' in value) {
      return (value as { toString: () => string }).toString();
    }
    return String(value);
  }
  private getCreditUsage(account: any) {
    const currentBalance = Math.max(0, this.toNumber(account.currentBalance));
    const creditLimit = this.toNumber(account.creditLimit);
    if (creditLimit <= 0) {
      return {
        creditUsagePercent: 0,
        availableCredit: null,
        isOverCreditLimit: false,
      };
    }
    const usage = Math.round((currentBalance / creditLimit) * 10000) / 100;
    const available = Math.round((creditLimit - currentBalance) * 100) / 100;
    return {
      creditUsagePercent: usage,
      availableCredit: available.toFixed(2),
      isOverCreditLimit: currentBalance > creditLimit,
    };
  }
  private getRiskLevel(account: any) {
    const currentBalance = this.toNumber(account.currentBalance);
    const { creditUsagePercent, isOverCreditLimit } = this.getCreditUsage(account);
    const now = Date.now();
    if (account.status === LedgerAccountStatus.Archived) return 'Archived';
    if (account.status === LedgerAccountStatus.Blocked) return 'Blocked';
    if (currentBalance <= 0) return 'Clear';
    if (isOverCreditLimit) return 'High';
    if (account.nextFollowUpDate) {
      const followUpTime = new Date(account.nextFollowUpDate).getTime();
      if (!Number.isNaN(followUpTime) && followUpTime < now) return 'High';
    }
    if (creditUsagePercent >= 90) return 'High';
    if (creditUsagePercent >= 70) return 'Medium';
    return 'Low';
  }
  private serializeAccount(account: any) {
    const credit = this.getCreditUsage(account);
    return {
      ...account,
      creditLimit: this.serializeDecimal(account.creditLimit),
      openingBalance: this.serializeDecimal(account.openingBalance),
      currentBalance: this.serializeDecimal(account.currentBalance),
      creditUsagePercent: credit.creditUsagePercent,
      availableCredit: credit.availableCredit,
      isOverCreditLimit: credit.isOverCreditLimit,
      riskLevel: this.getRiskLevel(account),
    };
  }
  private serializeEntry(entry: any) {
    const allocationsAsSource = Array.isArray(entry.allocationsAsSource)
      ? entry.allocationsAsSource.map((allocation: any) => ({
          ...allocation,
          amount: this.serializeDecimal(allocation.amount),
        }))
      : undefined;
    const allocationsAsTarget = Array.isArray(entry.allocationsAsTarget)
      ? entry.allocationsAsTarget.map((allocation: any) => ({
          ...allocation,
          amount: this.serializeDecimal(allocation.amount),
        }))
      : undefined;
    const allocations = Array.isArray(entry.allocationsAsSource)
      ? entry.allocationsAsSource.map((allocation: any) => ({
          id: allocation.id,
          paymentEntryId: allocation.sourceEntryId,
          sourceEntryId: allocation.sourceEntryId,
          targetEntryId: allocation.targetEntryId,
          targetReference:
            allocation.targetEntry?.sourceReference ||
            allocation.targetEntry?.description ||
            allocation.targetEntryId,
          appliedAmount: this.serializeDecimal(allocation.amount),
          amount: this.serializeDecimal(allocation.amount),
          note: allocation.note ?? null,
          createdAt: allocation.createdAt,
        }))
      : undefined;
    return {
      ...entry,
      debitAmount: this.serializeDecimal(entry.debitAmount),
      creditAmount: this.serializeDecimal(entry.creditAmount),
      balanceAfter: this.serializeDecimal(entry.balanceAfter),
      outletBalanceAfter:
        entry.outletBalanceAfter == null
          ? null
          : this.serializeDecimal(entry.outletBalanceAfter),
      allocationsAsSource,
      allocationsAsTarget,
      allocations,
    };
  }

  private serializePayment(payment: any) {
    if (!payment) return null;
    return {
      ...payment,
      amount: this.serializeDecimal(payment.amount),
      receivedAmount: this.serializeDecimal(payment.receivedAmount),
      changeReturn: this.serializeDecimal(payment.changeReturn),
      refundedAmount: this.serializeDecimal(payment.refundedAmount),
      parts: Array.isArray(payment.parts)
        ? payment.parts.map((part: any) => ({
            ...part,
            amount: this.serializeDecimal(part.amount),
          }))
        : [],
    };
  }
  private parseAllocationRequests(allocations: CollectLedgerPaymentDto['allocations'] | SupplierPaymentDto['allocations']) {
    if (!Array.isArray(allocations)) return [];
    return allocations.map((allocation: any, index) => {
      const targetEntryId = this.clean(
        allocation?.targetEntryId ?? allocation?.entryId,
      );
      if (!targetEntryId) {
        throw new BadRequestException(
          `Allocation #${index + 1} target entry is required`,
        );
      }
      return {
        targetEntryId,
        amount: this.parseMoney(
          allocation?.amount,
          `Allocation #${index + 1} amount`,
          { allowZero: false },
        ),
        note: this.clean(allocation?.note),
      };
    });
  }
  private async acquireTransactionAdvisoryLock(
    tx: Prisma.TransactionClient,
    lockKey: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ locked: boolean }>>(
      Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${lockKey})) AS "locked"`,
    );

    if (rows.length !== 1 || rows[0]?.locked !== true) {
      throw new BadRequestException(
        'Another ledger operation is already processing this account. Please try again.',
      );
    }
  }

  private async getOpenDebitAllocationTargets(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountId: string,
    options: {
      outletId?: string;
      kinds?: LedgerEntryKind[];
      sourceType?: LedgerSourceType;
      sourceIds?: string[];
    } = {},
  ) {
    const entries = await tx.ledgerEntry.findMany({
      where: {
        businessId,
        accountId,
        ...(options.outletId ? { outletId: options.outletId } : {}),
        direction: LedgerEntryDirection.Debit,
        isVoided: false,
        kind: options.kinds?.length
          ? { in: options.kinds }
          : { not: LedgerEntryKind.Void },
        ...(options.sourceType ? { sourceType: options.sourceType } : {}),
        ...(options.sourceIds ? { sourceId: { in: options.sourceIds } } : {}),
      },
      include: {
        allocationsAsTarget: {
          include: {
            sourceEntry: {
              select: {
                id: true,
                isVoided: true,
                sourceReference: true,
                description: true,
              },
            },
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return entries
      .map((entry) => {
        const debitAmount = this.toNumber(entry.debitAmount);
        const allocatedAmount = Array.isArray(entry.allocationsAsTarget)
          ? entry.allocationsAsTarget.reduce((sum, allocation: any) => {
              if (allocation.sourceEntry?.isVoided) {
                return sum;
              }
              return sum + this.toNumber(allocation.amount);
            }, 0)
          : 0;
        return {
          entry,
          remainingAmount: this.roundMoney(debitAmount - allocatedAmount),
        };
      })
      .filter((target) => target.remainingAmount > 0);
  }
  private resolveLedgerPaymentAllocations(
    amount: number,
    openTargets: Array<{ entry: any; remainingAmount: number }>,
    requestedAllocations: Array<{
      targetEntryId: string;
      amount: number;
      note?: string;
    }>,
  ) {
    const targetMap = new Map(
      openTargets.map((target) => [target.entry.id, target]),
    );
    if (requestedAllocations.length > 0) {
      const usedTargetIds = new Set<string>();
      const allocations = requestedAllocations.map((allocation) => {
        if (usedTargetIds.has(allocation.targetEntryId)) {
          throw new BadRequestException(
            'Duplicate allocation target entry is not allowed.',
          );
        }
        usedTargetIds.add(allocation.targetEntryId);
        const target = targetMap.get(allocation.targetEntryId);
        if (!target) {
          throw new BadRequestException(
            'Allocation target must be an open debit ledger entry for this account.',
          );
        }
        if (allocation.amount > target.remainingAmount) {
          throw new BadRequestException(
            `Allocation amount is greater than remaining due for ${target.entry.sourceReference || target.entry.description}`,
          );
        }
        return {
          targetEntryId: allocation.targetEntryId,
          targetReference:
            target.entry.sourceReference || target.entry.description || target.entry.id,
          amount: allocation.amount,
          note: allocation.note,
        };
      });
      const allocatedTotal = this.roundMoney(
        allocations.reduce((sum, allocation) => sum + allocation.amount, 0),
      );
      if (allocatedTotal !== this.roundMoney(amount)) {
        throw new BadRequestException(
          'Allocation total must exactly match settlement amount.',
        );
      }
      return allocations;
    }
    let remainingAmount = this.roundMoney(amount);
    const allocations: Array<{
      targetEntryId: string;
      targetReference: string;
      amount: number;
      note?: string;
    }> = [];
    for (const target of openTargets) {
      if (remainingAmount <= 0) break;
      const appliedAmount = this.roundMoney(
        Math.min(target.remainingAmount, remainingAmount),
      );
      if (appliedAmount <= 0) continue;
      allocations.push({
        targetEntryId: target.entry.id,
        targetReference:
          target.entry.sourceReference || target.entry.description || target.entry.id,
        amount: appliedAmount,
      });
      remainingAmount = this.roundMoney(remainingAmount - appliedAmount);
    }
    if (remainingAmount > 0) {
      throw new BadRequestException(
        'Not enough eligible open debit entries were found for this settlement.',
      );
    }
    return allocations;
  }

  private splitCollectionAllocations(
    allocations: Array<{
      targetEntryId: string;
      targetReference: string;
      amount: number;
      note?: string;
    }>,
    paymentAmount: number,
    discountAmount: number,
  ) {
    if (discountAmount <= 0) {
      return { paymentAllocations: allocations, discountAllocations: [] as typeof allocations };
    }
    const gross = this.roundMoney(
      allocations.reduce((sum, allocation) => sum + allocation.amount, 0),
    );
    if (gross <= 0) {
      throw new BadRequestException('Selected settlement amount must be greater than 0');
    }
    let remainingDiscount = this.roundMoney(discountAmount);
    let remainingPayment = this.roundMoney(paymentAmount);
    const paymentAllocations: typeof allocations = [];
    const discountAllocations: typeof allocations = [];

    allocations.forEach((allocation, index) => {
      const isLast = index === allocations.length - 1;
      const discountShare = isLast
        ? remainingDiscount
        : this.roundMoney(discountAmount * (allocation.amount / gross));
      const safeDiscountShare = this.roundMoney(
        Math.max(0, Math.min(allocation.amount, remainingDiscount, discountShare)),
      );
      const paymentShare = this.roundMoney(allocation.amount - safeDiscountShare);

      if (paymentShare > 0) {
        paymentAllocations.push({ ...allocation, amount: paymentShare });
        remainingPayment = this.roundMoney(remainingPayment - paymentShare);
      }
      if (safeDiscountShare > 0) {
        discountAllocations.push({ ...allocation, amount: safeDiscountShare });
        remainingDiscount = this.roundMoney(remainingDiscount - safeDiscountShare);
      }
    });

    if (Math.abs(remainingPayment) > 0.01 || Math.abs(remainingDiscount) > 0.01) {
      throw new BadRequestException('Settlement allocation split could not be reconciled safely');
    }
    return { paymentAllocations, discountAllocations };
  }

  private async buildAccountCode(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: LedgerAccountType,
  ) {
    const prefix =
      type === LedgerAccountType.Customer
        ? 'CUS'
        : type === LedgerAccountType.Supplier
          ? 'SUP'
          : type === LedgerAccountType.Staff
            ? 'STF'
            : type === LedgerAccountType.Owner
              ? 'OWN'
              : 'OTH';
    const count = await tx.ledgerAccount.count({
      where: { businessId, type },
    });
    return prefix + '-' + String(count + 1).padStart(5, '0');
  }
  private getEntryEffect(direction: LedgerEntryDirection, amount: number) {
    return direction === LedgerEntryDirection.Debit ? amount : -amount;
  }
  private async createLedgerEntry(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      outletId?: string;
      accountId: string;
      direction: LedgerEntryDirection;
      kind: LedgerEntryKind;
      sourceType: LedgerSourceType;
      sourceId?: string;
      sourceReference?: string;
      amount: number;
      paymentMethod?: PaymentMethod;
      handledByName?: string;
      paymentReceiptId?: string;
      taxInvoiceId?: string;
      orderId?: string;
      dueDate?: Date | null;
      description: string;
      note?: string;
      createdById?: string;
      createdByName?: string;
      allowNegativeBalance?: boolean;
    },
  ) {
    await this.acquireTransactionAdvisoryLock(
      tx,
      `ledger-account-balance:${payload.businessId}:${payload.accountId}`,
    );

    const account = await tx.ledgerAccount.findFirst({
      where: {
        id: payload.accountId,
        businessId: payload.businessId,
      },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived ledger account cannot be used');
    }

    const effect = this.getEntryEffect(payload.direction, payload.amount);
    const currentBalance = this.toNumber(account.currentBalance);
    const nextBalance = currentBalance + effect;

    let outletBalanceAfter: number | null = null;
    if (payload.outletId) {
      await this.acquireTransactionAdvisoryLock(
        tx,
        `ledger-outlet-balance:${payload.businessId}:${payload.outletId}:${payload.accountId}`,
      );
      const outletState = await this.getOutletAccountStateTx(
        tx,
        payload.businessId,
        payload.outletId,
        payload.accountId,
      );
      const nextOutletBalance =
        this.toNumber(outletState.currentBalance) + effect;
      if (nextOutletBalance < -0.005 && !payload.allowNegativeBalance) {
        throw new BadRequestException(
          'Ledger balance for the selected outlet cannot become negative',
        );
      }
      const updatedOutletState = await tx.ledgerAccountOutletState.update({
        where: {
          businessId_outletId_accountId: {
            businessId: payload.businessId,
            outletId: payload.outletId,
            accountId: payload.accountId,
          },
        },
        data: {
          currentBalance: this.toDecimal(nextOutletBalance),
          version: { increment: 1 },
        },
      });
      outletBalanceAfter = this.toNumber(updatedOutletState.currentBalance);
    } else if (nextBalance < -0.005 && !payload.allowNegativeBalance) {
      throw new BadRequestException('Ledger balance cannot become negative');
    }

    const updatedAccount = await tx.ledgerAccount.update({
      where: { id: account.id },
      data: {
        currentBalance: this.toDecimal(nextBalance),
      },
    });
    const entry = await tx.ledgerEntry.create({
      data: {
        businessId: payload.businessId,
        outletId: payload.outletId || undefined,
        accountId: account.id,
        direction: payload.direction,
        kind: payload.kind,
        sourceType: payload.sourceType,
        sourceId: payload.sourceId,
        sourceReference: payload.sourceReference,
        debitAmount:
          payload.direction === LedgerEntryDirection.Debit
            ? this.toDecimal(payload.amount)
            : this.toDecimal(0),
        creditAmount:
          payload.direction === LedgerEntryDirection.Credit
            ? this.toDecimal(payload.amount)
            : this.toDecimal(0),
        balanceAfter: this.toDecimal(nextBalance),
        outletBalanceAfter:
          outletBalanceAfter === null
            ? undefined
            : this.toDecimal(outletBalanceAfter),
        dueDate: payload.dueDate ?? undefined,
        paymentMethod: payload.paymentMethod,
        handledByName: payload.handledByName,
        paymentReceiptId: payload.paymentReceiptId,
        taxInvoiceId: payload.taxInvoiceId,
        orderId: payload.orderId,
        description: payload.description,
        note: payload.note,
        createdById: payload.createdById,
        createdByName: payload.createdByName,
      },
    });
    return {
      account: updatedAccount,
      entry,
    };
  }
  async recordPayrollEmployeeRecovery(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      outletId: string;
      accountId: string;
      recoveryId: string;
      recoveryNumber: string;
      payrollRunNumber: string;
      amount: number;
      reason: string;
      actorUserId: string;
      actorName: string;
    },
  ) {
    const outletId = this.clean(payload.outletId);
    if (!outletId) {
      throw new BadRequestException(
        'Payroll Ledger recovery requires an outlet authority',
      );
    }

    const outlet = await tx.outlet.findFirst({
      where: {
        id: outletId,
        businessId: payload.businessId,
      },
      select: { id: true },
    });
    if (!outlet) {
      throw new BadRequestException(
        'Payroll Ledger recovery outlet does not belong to this business',
      );
    }

    const amount = this.parseMoney(payload.amount, 'Employee recovery amount', {
      allowZero: false,
    });

    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(
        hashtext(${'ledger-account:' + payload.businessId + ':' + payload.accountId})
      )`,
    );

    const existing = await tx.ledgerEntry.findFirst({
      where: {
        businessId: payload.businessId,
        outletId,
        accountId: payload.accountId,
        sourceType: LedgerSourceType.Manual,
        sourceId: payload.recoveryId,
        kind: LedgerEntryKind.DueCollection,
        isVoided: false,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (existing) {
      if (
        this.roundMoney(this.toNumber(existing.creditAmount)) !==
          this.roundMoney(amount) ||
        existing.sourceReference !== payload.recoveryNumber
      ) {
        throw new BadRequestException(
          'Existing payroll recovery Ledger evidence does not match the requested recovery',
        );
      }
      if (existing.outletBalanceAfter === null) {
        throw new BadRequestException(
          'Existing payroll recovery Ledger evidence is missing its outlet balance snapshot',
        );
      }
      const account = await tx.ledgerAccount.findFirst({
        where: {
          id: payload.accountId,
          businessId: payload.businessId,
          type: LedgerAccountType.Staff,
          status: LedgerAccountStatus.Active,
        },
      });
      if (!account) {
        throw new BadRequestException(
          'Linked Staff Ledger account is not active',
        );
      }
      const balanceAfter = this.roundMoney(
        this.toNumber(existing.outletBalanceAfter),
      );
      return {
        entryId: existing.id,
        balanceBefore: this.roundMoney(balanceAfter + amount),
        balanceAfter,
        reused: true,
      };
    }

    const account = await tx.ledgerAccount.findFirst({
      where: {
        id: payload.accountId,
        businessId: payload.businessId,
        type: LedgerAccountType.Staff,
        status: LedgerAccountStatus.Active,
      },
    });
    if (!account) {
      throw new BadRequestException('Linked Staff Ledger account is not active');
    }

    const balanceBefore = this.roundMoney(
      await this.getOutletAccountBalanceTx(
        tx,
        payload.businessId,
        outletId,
        account.id,
      ),
    );
    if (balanceBefore <= 0) {
      throw new BadRequestException(
        'Linked Staff Ledger has no employee receivable in the selected outlet to recover',
      );
    }
    if (amount > balanceBefore) {
      throw new BadRequestException(
        `Recovery exceeds employee receivable for the selected outlet. Employee owes outlet=${balanceBefore.toFixed(2)} Requested=${amount.toFixed(2)}.`,
      );
    }

    const debitEntries = await tx.ledgerEntry.findMany({
      where: {
        businessId: payload.businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        isVoided: false,
        kind: { not: LedgerEntryKind.Void },
      },
      include: {
        allocationsAsTarget: {
          include: { sourceEntry: { select: { isVoided: true } } },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const openRows = debitEntries
      .map((entry) => {
        const allocated = entry.allocationsAsTarget
          .filter((allocation) => !allocation.sourceEntry?.isVoided)
          .reduce(
            (sum, allocation) => sum + this.toNumber(allocation.amount),
            0,
          );
        return {
          entry,
          open: this.roundMoney(
            Math.max(0, this.toNumber(entry.debitAmount) - allocated),
          ),
        };
      })
      .filter((row) => row.open > 0);
    const documentedOpen = this.roundMoney(
      openRows.reduce((sum, row) => sum + row.open, 0),
    );
    if (amount > documentedOpen) {
      throw new BadRequestException(
        `Recovery requires outlet-owned bill-wise/open-entry evidence. Documented open receivable=${documentedOpen.toFixed(2)} Requested=${amount.toFixed(2)}.`,
      );
    }

    const result = await this.createLedgerEntry(tx, {
      businessId: payload.businessId,
      outletId,
      accountId: account.id,
      direction: LedgerEntryDirection.Credit,
      kind: LedgerEntryKind.DueCollection,
      sourceType: LedgerSourceType.Manual,
      sourceId: payload.recoveryId,
      sourceReference: payload.recoveryNumber,
      amount,
      handledByName: payload.actorName,
      description: `Employee Balance Recovery from salary ${payload.payrollRunNumber}`,
      note: payload.reason,
      createdById: payload.actorUserId,
      createdByName: payload.actorName,
    });
    await tx.ledgerAccount.update({
      where: { id: account.id },
      data: { version: { increment: 1 } },
    });

    let remaining = this.roundMoney(amount);
    for (const row of openRows) {
      if (remaining <= 0) break;
      const applied = this.roundMoney(Math.min(row.open, remaining));
      await tx.ledgerEntryAllocation.create({
        data: {
          businessId: payload.businessId,
          outletId,
          accountId: account.id,
          sourceEntryId: result.entry.id,
          targetEntryId: row.entry.id,
          amount: this.toDecimal(applied),
          note: `Salary recovery ${payload.recoveryNumber}`,
          createdById: payload.actorUserId,
          createdByName: payload.actorName,
        },
      });
      remaining = this.roundMoney(remaining - applied);
    }
    if (remaining !== 0) {
      throw new BadRequestException(
        'Recovery allocation did not fully consume the requested amount',
      );
    }

    if (result.entry.outletBalanceAfter === null) {
      throw new BadRequestException(
        'Payroll recovery did not produce an outlet balance snapshot',
      );
    }
    const balanceAfter = this.roundMoney(
      this.toNumber(result.entry.outletBalanceAfter),
    );
    await tx.partyLedgerAuditEvent.create({
      data: {
        businessId: payload.businessId,
        outletId,
        ledgerAccountId: account.id,
        action: 'STAFF_SALARY_LEDGER_RECOVERY_PENDING',
        actorUserId: payload.actorUserId,
        actorName: payload.actorName,
        reason: payload.reason,
        beforeState: {
          currentBalance: balanceBefore.toFixed(2),
          scope: 'OUTLET',
        } as Prisma.InputJsonValue,
        afterState: {
          currentBalance: balanceAfter.toFixed(2),
          recoveryAmount: amount.toFixed(2),
          scope: 'OUTLET',
        } as Prisma.InputJsonValue,
        metadata: {
          recoveryId: payload.recoveryId,
          recoveryNumber: payload.recoveryNumber,
          ledgerEntryId: result.entry.id,
          authority: 'LEDGER_SERVICE',
          source: 'STAFF_PAYROLL',
          outletId,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      entryId: result.entry.id,
      balanceBefore,
      balanceAfter,
      reused: false,
    };
  }

  private async updateCashSessionLiveTotals(
    tx: Prisma.TransactionClient,
    businessId: string,
    cashSessionId: string,
  ) {
    const [session, cashPayments, movements] = await Promise.all([
      tx.cashSession.findFirst({
        where: { id: cashSessionId, businessId },
        select: { openingCash: true },
      }),
      tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId,
          method: { in: [PaymentMethod.Cash, PaymentMethod.Mixed] },
          source: { notIn: [PaymentSource.SupplierPayment, PaymentSource.StaffSettlement] },
        },
        include: { parts: true },
      }),
      tx.cashMovement.findMany({
        where: {
          businessId,
          cashSessionId,
        },
        select: {
          direction: true,
          amount: true,
          note: true,
        },
      }),
    ]);
    if (!session) {
      throw new NotFoundException('Cash drawer session not found');
    }
    const calculation = calculateCanonicalCashTotals({
      openingCash: session.openingCash,
      payments: cashPayments,
      movements,
    });
    await tx.cashSession.update({
      where: { id: cashSessionId },
      data: {
        expectedCash: this.toDecimal(calculation.expectedCash),
        cashIn: this.toDecimal(calculation.cashIn),
        cashOut: this.toDecimal(calculation.cashOut),
      },
    });
  }

  private getStartOfLocalDay(date = new Date()) {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    return start;
  }

  private getEndOfLocalDay(date = new Date()) {
    const end = this.getStartOfLocalDay(date);
    end.setDate(end.getDate() + 1);
    return end;
  }

  private getLedgerRegisterStatus(account: any, dueDate?: Date | null) {
    const balance = Math.max(0, this.toNumber(account.currentBalance));
    if (account.status === LedgerAccountStatus.Archived) return 'Archived';
    if (account.status === LedgerAccountStatus.Inactive) return 'Inactive';
    if (account.status === LedgerAccountStatus.Blocked) return 'Blocked';
    if (balance <= 0) return 'Clear';
    if (dueDate && dueDate.getTime() < this.getStartOfLocalDay().getTime()) {
      return 'Overdue';
    }
    return 'Due';
  }

  private getLedgerRegisterRisk(
    account: any,
    displayStatus: string,
    dueDate?: Date | null,
  ) {
    const balance = Math.max(0, this.toNumber(account.currentBalance));
    const limit = Math.max(0, this.toNumber(account.creditLimit));
    const usage = limit > 0 ? balance / limit : 0;
    const reminderCount = Math.max(0, this.toNumber(account.reminderCount));
    const overdueDays = dueDate
      ? Math.max(
          0,
          Math.floor(
            (this.getStartOfLocalDay().getTime() -
              this.getStartOfLocalDay(dueDate).getTime()) /
              86_400_000,
          ),
        )
      : 0;

    if (
      displayStatus === 'Blocked' ||
      overdueDays > 15 ||
      usage >= 1 ||
      reminderCount >= 4
    ) {
      return 'Critical';
    }
    if (
      displayStatus === 'Overdue' ||
      overdueDays >= 7 ||
      usage >= 0.8 ||
      reminderCount >= 3
    ) {
      return 'High';
    }
    if (overdueDays > 0 || usage >= 0.55 || reminderCount >= 1) {
      return 'Medium';
    }
    return 'Low';
  }

  private async decorateLedgerRegisterAccounts(
    businessId: string,
    outletId: string,
    accounts: any[],
  ) {
    if (accounts.length === 0) return [];
    const scopedAccounts = await this.withOutletBalances(
      businessId,
      outletId,
      accounts,
    );
    const accountIds = scopedAccounts.map((account) => account.id);
    const [entryTotals, openDebitEntries, lastCollections] = await Promise.all([
      this.prisma.ledgerEntry.groupBy({
        by: ['accountId'],
        where: {
          businessId,
          outletId,
          accountId: { in: accountIds },
          isVoided: false,
          kind: { not: LedgerEntryKind.Void },
        },
        _sum: {
          debitAmount: true,
          creditAmount: true,
        },
      }),
      this.prisma.ledgerEntry.findMany({
        where: {
          businessId,
          outletId,
          accountId: { in: accountIds },
          direction: LedgerEntryDirection.Debit,
          isVoided: false,
          kind: { not: LedgerEntryKind.Void },
        },
        select: {
          id: true,
          accountId: true,
          debitAmount: true,
          dueDate: true,
          createdAt: true,
          allocationsAsTarget: {
            where: { outletId },
            select: {
              amount: true,
              sourceEntry: {
                select: {
                  isVoided: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.ledgerEntry.groupBy({
        by: ['accountId'],
        where: {
          businessId,
          outletId,
          accountId: { in: accountIds },
          isVoided: false,
          kind: LedgerEntryKind.DueCollection,
        },
        _max: {
          createdAt: true,
        },
      }),
    ]);

    const totalsByAccount = new Map<
      string,
      { totalDebit: number; totalCredit: number }
    >(
      entryTotals.map((row: any) => [
        row.accountId,
        {
          totalDebit: this.toNumber(row._sum?.debitAmount),
          totalCredit: this.toNumber(row._sum?.creditAmount),
        },
      ]),
    );

    const openByAccount = new Map<
      string,
      {
        count: number;
        dueDate: Date | null;
      }
    >();
    for (const entry of openDebitEntries) {
      const allocated = entry.allocationsAsTarget.reduce(
        (sum, allocation) =>
          allocation.sourceEntry?.isVoided
            ? sum
            : sum + this.toNumber(allocation.amount),
        0,
      );
      const remaining = this.roundMoney(
        this.toNumber(entry.debitAmount) - allocated,
      );
      if (remaining <= 0) continue;
      const current = openByAccount.get(entry.accountId) ?? {
        count: 0,
        dueDate: null,
      };
      current.count += 1;
      if (
        entry.dueDate &&
        (!current.dueDate || entry.dueDate.getTime() < current.dueDate.getTime())
      ) {
        current.dueDate = entry.dueDate;
      }
      openByAccount.set(entry.accountId, current);
    }

    const lastCollectionByAccount = new Map<string, Date | null>(
      lastCollections.map((row: any) => [
        row.accountId,
        row._max?.createdAt ?? null,
      ]),
    );

    return scopedAccounts.map((account) => {
      const open = openByAccount.get(account.id) ?? {
        count: 0,
        dueDate: null,
      };
      const dueDate = open.dueDate;
      const displayStatus = this.getLedgerRegisterStatus(account, dueDate);
      const riskLevel = this.getLedgerRegisterRisk(
        account,
        displayStatus,
        dueDate,
      );
      const totals = totalsByAccount.get(account.id) ?? {
        totalDebit: 0,
        totalCredit: 0,
      };
      const overdueDays = dueDate
        ? Math.max(
            0,
            Math.floor(
              (this.getStartOfLocalDay().getTime() -
                this.getStartOfLocalDay(dueDate).getTime()) /
                86_400_000,
            ),
          )
        : 0;
      const agingBucket =
        !dueDate || dueDate.getTime() >= this.getStartOfLocalDay().getTime()
          ? 'Current'
          : overdueDays <= 30
            ? '1-30'
            : overdueDays <= 60
              ? '31-60'
              : overdueDays <= 90
                ? '61-90'
                : '90+';
      return {
        ...this.serializeAccount(account),
        displayStatus,
        riskLevel,
        dueDate,
        overdueDays,
        agingBucket,
        openItemsCount: open.count,
        lastCollectionAt: lastCollectionByAccount.get(account.id) ?? null,
        totalDebit: totals.totalDebit.toFixed(2),
        totalCredit: totals.totalCredit.toFixed(2),
      };
    });
  }

  private sortLedgerRegisterAccounts(
    accounts: any[],
    sort: LedgerRegisterSort,
  ) {
    const riskRank: Record<string, number> = {
      Low: 1,
      Medium: 2,
      High: 3,
      Critical: 4,
    };
    return [...accounts].sort((left, right) => {
      let result = 0;
      if (sort === 'Lowest Due') {
        result =
          this.toNumber(left.currentBalance) -
          this.toNumber(right.currentBalance);
      } else if (sort === 'Name A-Z') {
        result = String(left.name).localeCompare(String(right.name));
      } else if (sort === 'Risk High-Low') {
        result =
          (riskRank[right.riskLevel] ?? 0) -
          (riskRank[left.riskLevel] ?? 0);
        if (result === 0) {
          result =
            this.toNumber(right.currentBalance) -
            this.toNumber(left.currentBalance);
        }
      } else if (sort === 'Due Date') {
        const leftDue = left.dueDate
          ? new Date(left.dueDate).getTime()
          : Number.MAX_SAFE_INTEGER;
        const rightDue = right.dueDate
          ? new Date(right.dueDate).getTime()
          : Number.MAX_SAFE_INTEGER;
        result = leftDue - rightDue;
      } else {
        result =
          this.toNumber(right.currentBalance) -
          this.toNumber(left.currentBalance);
      }
      if (result !== 0) return result;
      const nameCompare = String(left.name).localeCompare(String(right.name));
      if (nameCompare !== 0) return nameCompare;
      return String(left.id).localeCompare(String(right.id));
    });
  }

  private async getLedgerRegisterTotals(businessId: string, outletId: string) {
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: { businessId },
    });
    const decorated = await this.decorateLedgerRegisterAccounts(
      businessId,
      outletId,
      accounts,
    );
    const todayStart = this.getStartOfLocalDay();
    const tomorrowStart = this.getEndOfLocalDay();
    const [
      collectionAggregate,
      collectionCount,
      supplierPaymentAggregate,
      supplierPaymentCount,
    ] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({
        where: {
          businessId,
          outletId,
          createdAt: { gte: todayStart, lt: tomorrowStart },
          isVoided: false,
          kind: LedgerEntryKind.DueCollection,
          creditAmount: { gt: 0 },
        },
        _sum: { creditAmount: true },
      }),
      this.prisma.ledgerEntry.count({
        where: {
          businessId,
          outletId,
          createdAt: { gte: todayStart, lt: tomorrowStart },
          isVoided: false,
          kind: LedgerEntryKind.DueCollection,
          creditAmount: { gt: 0 },
        },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: {
          businessId,
          outletId,
          createdAt: { gte: todayStart, lt: tomorrowStart },
          isVoided: false,
          kind: LedgerEntryKind.SupplierPayment,
          creditAmount: { gt: 0 },
        },
        _sum: { creditAmount: true },
      }),
      this.prisma.ledgerEntry.count({
        where: {
          businessId,
          outletId,
          createdAt: { gte: todayStart, lt: tomorrowStart },
          isVoided: false,
          kind: LedgerEntryKind.SupplierPayment,
          creditAmount: { gt: 0 },
        },
      }),
    ]);

    const activeAccounts = decorated.filter(
      (account) => account.displayStatus !== 'Archived',
    );
    const receivableAccounts = activeAccounts.filter(
      (account) =>
        account.type !== LedgerAccountType.Supplier &&
        this.toNumber(account.currentBalance) > 0,
    );
    const supplierAccounts = activeAccounts.filter(
      (account) =>
        account.type === LedgerAccountType.Supplier &&
        this.toNumber(account.currentBalance) > 0,
    );
    const receivableDue = receivableAccounts.reduce(
      (sum, account) => sum + Math.max(0, this.toNumber(account.currentBalance)),
      0,
    );
    const supplierPayable = supplierAccounts.reduce(
      (sum, account) => sum + Math.max(0, this.toNumber(account.currentBalance)),
      0,
    );
    const receivableAccountIds = receivableAccounts.map((account) => account.id);
    const [receivableDebitEntries, receivableCreditEntries] =
      receivableAccountIds.length > 0
        ? await Promise.all([
            this.prisma.ledgerEntry.findMany({
              where: {
                businessId,
                outletId,
                accountId: { in: receivableAccountIds },
                direction: LedgerEntryDirection.Debit,
                isVoided: false,
                kind: { not: LedgerEntryKind.Void },
              },
              select: {
                id: true,
                debitAmount: true,
                dueDate: true,
                allocationsAsTarget: {
                  where: { outletId },
                  select: {
                    amount: true,
                    sourceEntry: {
                      select: { isVoided: true },
                    },
                  },
                },
              },
            }),
            this.prisma.ledgerEntry.findMany({
              where: {
                businessId,
                outletId,
                accountId: { in: receivableAccountIds },
                direction: LedgerEntryDirection.Credit,
                isVoided: false,
                kind: { not: LedgerEntryKind.Void },
              },
              select: {
                id: true,
                creditAmount: true,
                allocationsAsSource: {
                  where: { outletId },
                  select: {
                    amount: true,
                    targetEntry: {
                      select: { isVoided: true },
                    },
                  },
                },
              },
            }),
          ])
        : [[], []];

    const agingTemplate = {
      Current: 0,
      '1-30': 0,
      '31-60': 0,
      '61-90': 0,
      '90+': 0,
    } as Record<string, number>;
    const receivableAging = { ...agingTemplate };
    const payableAging = { ...agingTemplate };
    const receivableToday = this.getStartOfLocalDay();
    let receivableOpenDocumentsAmount = 0;
    let receivableOpenDocumentCount = 0;
    let overdueReceivableAmount = 0;
    let overdueReceivableDocuments = 0;

    for (const entry of receivableDebitEntries) {
      const allocated = entry.allocationsAsTarget.reduce(
        (sum, allocation) =>
          allocation.sourceEntry?.isVoided
            ? sum
            : sum + this.toNumber(allocation.amount),
        0,
      );
      const remaining = this.roundMoney(
        this.toNumber(entry.debitAmount) - allocated,
      );
      if (remaining <= 0) continue;

      receivableOpenDocumentsAmount = this.roundMoney(
        receivableOpenDocumentsAmount + remaining,
      );
      receivableOpenDocumentCount += 1;

      let bucket = 'Current';
      if (entry.dueDate) {
        const due = this.getStartOfLocalDay(entry.dueDate);
        if (due.getTime() < receivableToday.getTime()) {
          const overdueDays = Math.max(
            1,
            Math.floor(
              (receivableToday.getTime() - due.getTime()) / 86_400_000,
            ),
          );
          bucket =
            overdueDays <= 30
              ? '1-30'
              : overdueDays <= 60
                ? '31-60'
                : overdueDays <= 90
                  ? '61-90'
                  : '90+';
          overdueReceivableAmount = this.roundMoney(
            overdueReceivableAmount + remaining,
          );
          overdueReceivableDocuments += 1;
        }
      }

      receivableAging[bucket] = this.roundMoney(
        (receivableAging[bucket] ?? 0) + remaining,
      );
    }

    let receivableUnappliedCredits = 0;
    for (const entry of receivableCreditEntries) {
      const allocated = entry.allocationsAsSource.reduce(
        (sum, allocation) =>
          allocation.targetEntry?.isVoided
            ? sum
            : sum + this.toNumber(allocation.amount),
        0,
      );
      const unapplied = this.roundMoney(
        this.toNumber(entry.creditAmount) - allocated,
      );
      if (unapplied <= 0) continue;
      receivableUnappliedCredits = this.roundMoney(
        receivableUnappliedCredits + unapplied,
      );
    }

    const receivableNetOpen = this.roundMoney(
      receivableOpenDocumentsAmount - receivableUnappliedCredits,
    );
    const receivableReconciliationDifference = this.roundMoney(
      receivableNetOpen - receivableDue,
    );

    const overduePayableAmount = supplierAccounts
      .filter((account) => account.displayStatus === 'Overdue')
      .reduce(
        (sum, account) => sum + Math.max(0, this.toNumber(account.currentBalance)),
        0,
      );

    for (const account of supplierAccounts) {
      const bucket = String(account.agingBucket ?? 'Current');
      payableAging[bucket] =
        (payableAging[bucket] ?? 0) +
        Math.max(0, this.toNumber(account.currentBalance));
    }

    const todayKey = this.getStartOfLocalDay().getTime();

    return {
      outstanding: (receivableDue + supplierPayable).toFixed(2),
      receivableDue: receivableDue.toFixed(2),
      supplierPayable: supplierPayable.toFixed(2),
      receivableAccounts: receivableAccounts.length,
      supplierAccounts: supplierAccounts.length,
      totalAccounts: decorated.length,
      todayCollection: this.toNumber(
        collectionAggregate._sum.creditAmount,
      ).toFixed(2),
      todayCollectionCount: collectionCount,
      todayPayment: this.toNumber(
        supplierPaymentAggregate._sum.creditAmount,
      ).toFixed(2),
      todayPaymentCount: supplierPaymentCount,
      overdue: decorated.filter(
        (account) => account.displayStatus === 'Overdue',
      ).length,
      overdueReceivableAmount: overdueReceivableAmount.toFixed(2),
      overdueReceivableDocuments,
      receivableOpenDocumentsAmount: receivableOpenDocumentsAmount.toFixed(2),
      receivableOpenDocumentCount,
      receivableUnappliedCredits: receivableUnappliedCredits.toFixed(2),
      receivableNetOpen: receivableNetOpen.toFixed(2),
      receivableReconciliationDifference:
        receivableReconciliationDifference.toFixed(2),
      overduePayableAmount: overduePayableAmount.toFixed(2),
      blocked: decorated.filter(
        (account) => account.displayStatus === 'Blocked',
      ).length,
      dueToday: decorated.filter(
        (account) =>
          account.dueDate &&
          this.getStartOfLocalDay(new Date(account.dueDate)).getTime() ===
            todayKey &&
          this.toNumber(account.currentBalance) > 0,
      ).length,
      highRisk: decorated.filter(
        (account) =>
          account.riskLevel === 'High' || account.riskLevel === 'Critical',
      ).length,
      receivableAging: Object.fromEntries(
        Object.entries(receivableAging).map(([key, value]) => [
          key,
          value.toFixed(2),
        ]),
      ),
      payableAging: Object.fromEntries(
        Object.entries(payableAging).map(([key, value]) => [
          key,
          value.toFixed(2),
        ]),
      ),
    };
  }

  async getAccountRegister(
    businessId: string,
    outletId: string,
    query: LedgerAccountsRegisterQueryDto,
  ) {
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const type = query.type ?? 'All';
    const status: LedgerRegisterStatus = query.status ?? 'All';
    const sort: LedgerRegisterSort = query.sort ?? 'Highest Due';
    const quickFilter: LedgerQuickFilter = query.quickFilter ?? 'all';
    const taxRegistration: LedgerTaxRegistrationFilter =
      query.taxRegistration ?? 'All';
    const balance: LedgerBalanceState = query.balance ?? 'All';
    const aging: LedgerAgingBucket = query.aging ?? 'All';
    const where: Prisma.LedgerAccountWhereInput = { businessId };

    if (type !== 'All') {
      where.type = this.normalizeAccountType(type);
    }

    const search = this.clean(query.search);
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { panOrVat: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { contactPerson: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (quickFilter === 'receivableDue') {
      where.type = {
        in: [
          LedgerAccountType.Customer,
          LedgerAccountType.Staff,
          LedgerAccountType.Owner,
          LedgerAccountType.Other,
        ],
      };
    } else if (quickFilter === 'supplierPayable') {
      where.type = LedgerAccountType.Supplier;
    } else if (quickFilter === 'todayPayment') {
      where.entries = {
        some: {
          outletId,
          createdAt: {
            gte: this.getStartOfLocalDay(),
            lt: this.getEndOfLocalDay(),
          },
          isVoided: false,
          kind: {
            in: [
              LedgerEntryKind.DueCollection,
              LedgerEntryKind.SupplierPayment,
            ],
          },
          creditAmount: { gt: 0 },
        },
      };
    } else if (quickFilter === 'blocked') {
      where.status = LedgerAccountStatus.Blocked;
    }

    const rawAccounts = await this.prisma.ledgerAccount.findMany({ where });
    const decoratedAccounts = await this.decorateLedgerRegisterAccounts(
      businessId,
      outletId,
      rawAccounts,
    );
    const filteredAccounts = decoratedAccounts.filter((account) => {
      const outletBalance = this.toNumber(account.currentBalance);
      if (quickFilter === 'receivableDue' && outletBalance <= 0.005) {
        return false;
      }
      if (quickFilter === 'supplierPayable' && outletBalance <= 0.005) {
        return false;
      }
      if (status !== 'All' && account.displayStatus !== status) {
        return false;
      }
      if (
        taxRegistration !== 'All' &&
        account.taxRegistrationType !== taxRegistration
      ) {
        return false;
      }
      const currentBalance = this.toNumber(account.currentBalance);
      const isSupplier = account.type === LedgerAccountType.Supplier;
      const displayedDebit =
        !isSupplier && currentBalance > 0.005
          ? currentBalance
          : isSupplier && currentBalance < -0.005
            ? Math.abs(currentBalance)
            : 0;
      const displayedCredit =
        isSupplier && currentBalance > 0.005
          ? currentBalance
          : !isSupplier && currentBalance < -0.005
            ? Math.abs(currentBalance)
            : 0;
      if (balance === 'Debit' && displayedDebit <= 0) return false;
      if (balance === 'Credit' && displayedCredit <= 0) return false;
      if (balance === 'Zero' && Math.abs(currentBalance) >= 0.005) return false;
      if (aging !== 'All' && account.agingBucket !== aging) return false;
      return true;
    });
    const sortedAccounts = this.sortLedgerRegisterAccounts(
      filteredAccounts,
      sort,
    );
    const total = sortedAccounts.length;
    const resolved = resolvePaginationForTotal(parsed, total, {
      emptyTotalPages: 0,
    });
    const items = sortedAccounts.slice(
      resolved.skip,
      resolved.skip + resolved.pageSize,
    );
    const totals = await this.getLedgerRegisterTotals(businessId, outletId);

    return {
      items,
      accounts: items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total,
          itemCount: items.length,
        },
        { emptyTotalPages: 0 },
      ),
      totals,
      filters: {
        search,
        type,
        status,
        sort,
        quickFilter,
        taxRegistration,
        balance,
        aging,
      },
    };
  }

  async getAccounts(
    businessId: string,
    outletId: string,
    filters: { type?: string; status?: string; search?: string },
  ) {
    const where: Prisma.LedgerAccountWhereInput = { businessId };
    if (filters.type && filters.type !== 'All') {
      where.type = this.normalizeAccountType(filters.type);
    }
    if (filters.status && filters.status !== 'All') {
      where.status = this.normalizeAccountStatus(filters.status);
    }
    const search = this.clean(filters.search);
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { panOrVat: { contains: search, mode: 'insensitive' } },
      ];
    }
    const accounts = await this.prisma.ledgerAccount.findMany({
      where,
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });
    const scopedAccounts = await this.withOutletBalances(
      businessId,
      outletId,
      accounts,
    );

    const posCreditAccounts = scopedAccounts.filter(
      (account) =>
        account.type === LedgerAccountType.Customer ||
        account.type === LedgerAccountType.Staff,
    );
    const posCreditAccountIds = posCreditAccounts.map(
      (account) => account.id,
    );
    const posCreditLinks = posCreditAccountIds.length
      ? await this.prisma.partyLedgerIdentityLink.findMany({
          where: {
            businessId,
            ledgerAccountId: { in: posCreditAccountIds },
          },
          select: {
            ledgerAccountId: true,
            identityType: true,
            sourceEntityId: true,
          },
        })
      : [];
    const linkByAccount = new Map(
      posCreditLinks.map((link) => [link.ledgerAccountId, link]),
    );
    const customerIds = [
      ...new Set(
        posCreditLinks
          .filter(
            (link) =>
              link.identityType === PartyLedgerIdentityType.CUSTOMER,
          )
          .map((link) => link.sourceEntityId),
      ),
    ];
    const employeeIds = [
      ...new Set(
        posCreditLinks
          .filter(
            (link) =>
              link.identityType ===
              PartyLedgerIdentityType.WORKFORCE_EMPLOYEE,
          )
          .map((link) => link.sourceEntityId),
      ),
    ];
    const [customers, employees] = await Promise.all([
      customerIds.length
        ? this.prisma.customer.findMany({
            where: { businessId, id: { in: customerIds } },
            select: {
              id: true,
              customerNumber: true,
              displayName: true,
              panOrVat: true,
              status: true,
              mergedIntoCustomerId: true,
            },
          })
        : Promise.resolve([]),
      employeeIds.length
        ? this.prisma.workforceEmployee.findMany({
            where: { businessId, id: { in: employeeIds } },
            select: {
              id: true,
              employeeNumber: true,
              fullName: true,
              status: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const customerById = new Map(
      customers.map((customer) => [customer.id, customer]),
    );
    const employeeById = new Map(
      employees.map((employee) => [employee.id, employee]),
    );

    const decoratedAccounts = scopedAccounts.map((account) => {
      const serialized = this.serializeAccount(account);
      if (
        account.type !== LedgerAccountType.Customer &&
        account.type !== LedgerAccountType.Staff
      ) {
        return serialized;
      }

      const link = linkByAccount.get(account.id);
      const limit = this.toNumber(account.creditLimit);
      const balance = this.toNumber(account.currentBalance);
      const available =
        limit > 0 ? Math.max(0, this.roundMoney(limit - balance)) : null;
      let posCreditEligible = true;
      let posCreditBlockReason: string | null = null;
      let posCreditPartyType: 'CUSTOMER' | 'COMPANY' | 'STAFF';
      let canonicalPartyId: string | null = null;
      let canonicalPartyReference: string | null = null;

      if (account.status !== LedgerAccountStatus.Active) {
        posCreditEligible = false;
        posCreditBlockReason = 'Credit account is not active.';
      } else if (limit > 0 && (available ?? 0) <= 0) {
        posCreditEligible = false;
        posCreditBlockReason = 'No available credit remains.';
      }

      if (account.type === LedgerAccountType.Customer) {
        const kind =
          account.customerReceivablePartyKind ??
          CustomerReceivablePartyKind.INDIVIDUAL;
        posCreditPartyType =
          kind === CustomerReceivablePartyKind.COMPANY
            ? 'COMPANY'
            : 'CUSTOMER';

        if (
          !link ||
          link.identityType !== PartyLedgerIdentityType.CUSTOMER
        ) {
          posCreditEligible = false;
          posCreditBlockReason =
            'Canonical Customer identity is not linked.';
        } else {
          const customer = customerById.get(link.sourceEntityId);
          canonicalPartyId = customer?.id ?? null;
          canonicalPartyReference = customer
            ? `CUS-${String(customer.customerNumber).padStart(6, '0')}`
            : null;
          if (
            !customer ||
            customer.status !== 'ACTIVE' ||
            customer.mergedIntoCustomerId
          ) {
            posCreditEligible = false;
            posCreditBlockReason =
              'Linked Customer identity is not active.';
          } else if (
            kind === CustomerReceivablePartyKind.COMPANY &&
            (account.taxRegistrationType === 'NONE' ||
              !account.panOrVat ||
              !customer.panOrVat ||
              this.clean(account.panOrVat).replace(/\s+/g, '').toUpperCase() !==
                this.clean(customer.panOrVat)
                  .replace(/\s+/g, '')
                  .toUpperCase())
          ) {
            posCreditEligible = false;
            posCreditBlockReason =
              'Company credit requires one consistent governed PAN/VAT identity.';
          }
        }
      } else {
        posCreditPartyType = 'STAFF';
        if (
          !link ||
          link.identityType !==
            PartyLedgerIdentityType.WORKFORCE_EMPLOYEE
        ) {
          posCreditEligible = false;
          posCreditBlockReason =
            'Canonical Workforce Employee identity is not linked.';
        } else {
          const employee = employeeById.get(link.sourceEntityId);
          canonicalPartyId = employee?.id ?? null;
          canonicalPartyReference = employee?.employeeNumber ?? null;
          if (!employee || employee.status !== 'ACTIVE') {
            posCreditEligible = false;
            posCreditBlockReason =
              'Linked Workforce Employee is not active.';
          }
        }
      }

      return {
        ...serialized,
        customerReceivablePartyKind:
          account.type === LedgerAccountType.Customer
            ? account.customerReceivablePartyKind ??
              CustomerReceivablePartyKind.INDIVIDUAL
            : null,
        posCreditPartyType,
        posCreditEligible,
        posCreditBlockReason,
        canonicalPartyId,
        canonicalPartyReference,
      };
    });

    const summary = scopedAccounts.reduce(
      (acc, account) => {
        const balance = this.toNumber(account.currentBalance);
        acc.outstanding += balance;
        if (
          account.status === LedgerAccountStatus.Blocked &&
          balance > 0
        ) {
          acc.blockedOutstanding += balance;
        }
        if (
          account.nextFollowUpDate &&
          new Date(account.nextFollowUpDate).getTime() < Date.now() &&
          balance > 0
        ) {
          acc.overdueFollowUps += 1;
        }
        return acc;
      },
      {
        outstanding: 0,
        blockedOutstanding: 0,
        overdueFollowUps: 0,
      },
    );
    return {
      summary: {
        outstanding: summary.outstanding.toFixed(2),
        blockedOutstanding: summary.blockedOutstanding.toFixed(2),
        overdueFollowUps: summary.overdueFollowUps,
        accountCount: scopedAccounts.length,
      },
      accounts: decoratedAccounts,
    };
  }
  async createAccount(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string | null,
    body: CreateLedgerAccountDto,
  ) {
    const name = this.clean(body.name);
    const type = this.normalizeAccountType(body.type);
    if (type === LedgerAccountType.Supplier) {
      throw new BadRequestException(
        'Supplier accounts must originate from Procurement supplier onboarding.',
      );
    }
    if (type === LedgerAccountType.Customer) {
      throw new BadRequestException(
        'Customer credit accounts must be opened through the professional Accounts flow so they are linked to the canonical Customer CRM identity.',
      );
    }
    const creditLimit = this.parseMoney(body.creditLimit ?? 0, 'Credit limit');
    const openingBalance = this.parseMoney(
      body.openingBalance ?? 0,
      'Opening balance',
    );
    const nextFollowUpDate = this.parseOptionalDate(
      body.nextFollowUpDate,
      'Next follow-up date',
    );
    const lastContactedAt = this.parseOptionalDate(
      body.lastContactedAt,
      'Last contacted date',
    );
    const userName = await this.getUserName(userId);
    if (!name) {
      throw new BadRequestException('Account name is required');
    }

    const openingOutletId =
      openingBalance > 0
        ? await this.requireOperationalOutlet(
            businessId,
            userId,
            userRole,
            requestedOutletId || '',
            'ledger.account.manage',
          )
        : null;

    return this.prisma.$transaction(async (tx) => {
      const code =
        this.clean(body.code) || (await this.buildAccountCode(tx, businessId, type));
      const existing = await tx.ledgerAccount.findFirst({
        where: { businessId, code },
      });
      if (existing) {
        throw new BadRequestException('Ledger account code already exists');
      }
      const account = await tx.ledgerAccount.create({
        data: {
          businessId,
          type,
          code,
          name,
          phone: this.clean(body.phone) || undefined,
          email: this.clean(body.email) || undefined,
          panOrVat: this.clean(body.panOrVat) || undefined,
          address: this.clean(body.address) || undefined,
          contactPerson: this.clean(body.contactPerson) || undefined,
          creditLimit: this.toDecimal(creditLimit),
          openingBalance: this.toDecimal(openingBalance),
          currentBalance: this.toDecimal(0),
          notes: this.clean(body.notes) || undefined,
          nextFollowUpDate: nextFollowUpDate || undefined,
          lastContactedAt: lastContactedAt || undefined,
          createdById: userId,
          createdByName: userName,
        },
      });
      if (openingBalance > 0 && openingOutletId) {
        const result = await this.createLedgerEntry(tx, {
          businessId,
          outletId: openingOutletId,
          accountId: account.id,
          direction: LedgerEntryDirection.Debit,
          kind: LedgerEntryKind.OpeningBalance,
          sourceType: LedgerSourceType.Manual,
          amount: openingBalance,
          dueDate: nextFollowUpDate || undefined,
          description: 'Opening balance',
          createdById: userId,
          createdByName: userName,
        });
        return this.serializeAccount(result.account);
      }
      return this.serializeAccount(account);
    });
  }
  async getStatement(businessId: string, accountId: string, outletId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    const [scopedAccount] = await this.withOutletBalances(
      businessId,
      outletId,
      [account],
    );
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        businessId,
        outletId,
        accountId,
      },
      include: {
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
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    return {
      account: this.serializeAccount(scopedAccount),
      entries: entries.map((entry) => this.serializeEntry(entry)),
      allocationStatus:
        'Bill-wise allocation enabled. Collections are allocated to open debit entries oldest first unless manual allocation is supplied.',
    };
  }
  async updateAccount(
    businessId: string,
    accountId: string,
    body: UpdateLedgerAccountDto,
  ) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account must be restored before editing');
    }
    if ((body as any).type !== undefined) {
      const requestedType = this.normalizeAccountType((body as any).type);
      if (requestedType !== account.type) {
        throw new BadRequestException('Ledger account type cannot be changed after creation');
      }
    }
    const requestedCreditLimit =
      body.creditLimit !== undefined
        ? this.parseMoney(body.creditLimit, 'Credit limit')
        : null;
    if (
      account.type === LedgerAccountType.Customer &&
      requestedCreditLimit !== null &&
      requestedCreditLimit > 0
    ) {
      const identity = await this.prisma.partyLedgerIdentityLink.findUnique({
        where: { ledgerAccountId: account.id },
      });
      if (
        !identity ||
        identity.identityType !== PartyLedgerIdentityType.CUSTOMER
      ) {
        throw new BadRequestException(
          'Link this customer ledger account to the canonical Customer CRM identity before enabling credit.',
        );
      }
      const customer = await this.prisma.customer.findFirst({
        where: {
          id: identity.sourceEntityId,
          businessId,
          status: 'ACTIVE',
          mergedIntoCustomerId: null,
        },
        select: { id: true },
      });
      if (!customer) {
        throw new BadRequestException(
          'The linked Customer CRM identity is not active. New credit cannot be enabled.',
        );
      }
    }

    const data: Prisma.LedgerAccountUpdateInput = {};
    if (body.name !== undefined) data.name = this.clean(body.name);
    if (body.phone !== undefined) data.phone = this.clean(body.phone) || null;
    if (body.email !== undefined) data.email = this.clean(body.email) || null;
    if (body.panOrVat !== undefined) data.panOrVat = this.clean(body.panOrVat) || null;
    if (body.address !== undefined) data.address = this.clean(body.address) || null;
    if (body.contactPerson !== undefined) {
      data.contactPerson = this.clean(body.contactPerson) || null;
    }
    if (requestedCreditLimit !== null) {
      data.creditLimit = this.toDecimal(requestedCreditLimit);
    }
    if (body.notes !== undefined) data.notes = this.clean(body.notes) || null;
    if (body.nextFollowUpDate !== undefined) {
      data.nextFollowUpDate = this.parseOptionalDate(
        body.nextFollowUpDate,
        'Next follow-up date',
      );
    }
    if (body.lastContactedAt !== undefined) {
      data.lastContactedAt = this.parseOptionalDate(
        body.lastContactedAt,
        'Last contacted date',
      );
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data,
    });
    return this.serializeAccount(updated);
  }
  async updateFollowUp(
    businessId: string,
    userId: string,
    accountId: string,
    body: LedgerFollowUpDto,
  ) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account must be restored before follow-up');
    }
    const nextFollowUpDate = this.parseOptionalDate(
      body.nextFollowUpDate,
      'Next follow-up date',
    );
    const contactedAt =
      this.parseOptionalDate(
        body.lastContactedAt ?? body.contactedAt,
        'Last contacted date',
      ) || new Date();
    const note = this.clean(body.note);
    const userName = await this.getUserName(userId);
    const notes =
      note && account.notes
        ? `${account.notes}\n[${new Date().toISOString()}] Follow-up by ${userName}: ${note}`
        : note
          ? `[${new Date().toISOString()}] Follow-up by ${userName}: ${note}`
          : account.notes;
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        nextFollowUpDate: nextFollowUpDate || null,
        lastContactedAt: contactedAt,
        reminderCount: body.incrementReminder
          ? { increment: 1 }
          : account.reminderCount,
        notes,
      },
    });
    return this.serializeAccount(updated);
  }
  async blockAccount(businessId: string, accountId: string, reason?: string) {
    const cleanReason = this.clean(reason);
    if (!cleanReason) {
      throw new BadRequestException('Block reason is required');
    }
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account cannot be blocked');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Blocked,
        blockedReason: cleanReason,
      },
    });
    return this.serializeAccount(updated);
  }
  async unblockAccount(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account cannot be unblocked');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Active,
        blockedReason: null,
      },
    });
    return this.serializeAccount(updated);
  }
  async archiveAccount(businessId: string, accountId: string, reason?: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (this.toNumber(account.currentBalance) > 0) {
      throw new BadRequestException(
        'Account with outstanding balance cannot be archived',
      );
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Archived,
        archivedAt: new Date(),
        archivedReason: this.clean(reason) || undefined,
      },
    });
    return this.serializeAccount(updated);
  }
  async restoreAccount(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status !== LedgerAccountStatus.Archived) {
      throw new BadRequestException('Only archived accounts can be restored');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Active,
        archivedAt: null,
        archivedReason: null,
      },
    });
    return this.serializeAccount(updated);
  }
  async manualAdjustment(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: ManualLedgerAdjustmentDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.adjustment.create',
    );
    const accountId = this.clean(body.accountId);
    const direction = this.normalizeDirection(body.direction);
    const amount = this.parseMoney(body.amount, 'Adjustment amount', {
      allowZero: false,
    });
    const description = this.clean(body.description);
    const note = this.clean(body.note);
    const dueDate = this.parseOptionalDate(body.dueDate, 'Due date');
    if (!accountId) {
      throw new BadRequestException('Ledger account is required');
    }
    if (!description) {
      throw new BadRequestException('Adjustment description is required');
    }
    if ([
      'Customer advance received',
      'Customer advance release',
      'Customer advance application',
      'Accounts receivable write-off',
      'Receivable write-off reversal',
    ].includes(description)) {
      throw new BadRequestException('This adjustment description is reserved for a governed AR workflow');
    }
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const result = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId,
        direction,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        amount,
        dueDate,
        description,
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      return {
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };
    });
  }
  async collectPayment(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: CollectLedgerPaymentDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.payment.collect',
    );
    const accountId = this.clean(body.accountId);
    const amount = this.parseMoney(body.amount, 'Collection amount', {
      allowZero: false,
    });
    const method = this.normalizeReceivedTenderMethod(body.method);
    const note = this.clean(body.note);
    const discountMode = this.clean(body.discountMode || 'NONE').toUpperCase();
    const discountReason = this.clean(body.discountReason);
    const requestedAllocations = this.parseAllocationRequests(body.allocations);
    const actor = await this.getUserIdentity(userId);

    if (!accountId) {
      throw new BadRequestException('Ledger account is required');
    }
    if (!['NONE', 'AMOUNT', 'PERCENT'].includes(discountMode)) {
      throw new BadRequestException('Discount mode must be NONE, AMOUNT, or PERCENT');
    }
    let discountAmount = 0;
    let discountPercent = 0;
    let settledAmount = amount;
    if (discountMode !== 'NONE') {
      const requestedAllocationTotal =
        requestedAllocations.length > 0
          ? this.roundMoney(
              requestedAllocations.reduce(
                (sum, allocation) => sum + allocation.amount,
                0,
              ),
            )
          : 0;

      if (discountMode === 'AMOUNT') {
        discountAmount = this.parseMoney(body.discountValue, 'Discount amount', {
          allowZero: false,
        });
        settledAmount =
          requestedAllocations.length > 0
            ? requestedAllocationTotal
            : this.roundMoney(amount + discountAmount);
      } else {
        discountPercent = this.parseMoney(body.discountValue, 'Discount percent', {
          allowZero: false,
        });
        if (discountPercent >= 100) {
          throw new BadRequestException('Discount percent must be less than 100');
        }

        if (requestedAllocations.length > 0) {
          settledAmount = requestedAllocationTotal;
          discountAmount = this.roundMoney(
            settledAmount * (discountPercent / 100),
          );
        } else {
          settledAmount = this.roundMoney(
            amount / (1 - discountPercent / 100),
          );
          discountAmount = this.roundMoney(settledAmount - amount);
        }
      }

      if (discountAmount <= 0 || discountAmount >= settledAmount) {
        throw new BadRequestException(
          'Settlement discount must be greater than 0 and less than the settlement amount.',
        );
      }
      if (discountReason.length < 5) {
        throw new BadRequestException('Discount reason must be at least 5 characters');
      }
      if (
        actor.role !== UserRole.OWNER &&
        actor.role !== UserRole.MANAGER &&
        actor.role !== UserRole.ACCOUNTANT
      ) {
        throw new BadRequestException(
          'Settlement discounts require Owner, Manager, or Accountant authority.',
        );
      }
      if (this.roundMoney(amount + discountAmount) !== settledAmount) {
        throw new BadRequestException(
          'Amount received plus discount must exactly equal the settlement amount.',
        );
      }
    }

    const committed = await this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(tx, `ledger-settlement:${businessId}:${accountId}`);
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Ledger account not found');
      }
      if (account.type === LedgerAccountType.Supplier) {
        throw new BadRequestException(
          'Use supplier-payment endpoint for supplier accounts',
        );
      }
      if (account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Archived ledger account cannot be used');
      }
      const outletBalance = await this.getOutletAccountBalanceTx(
        tx,
        businessId,
        outletId,
        account.id,
      );
      if (settledAmount > outletBalance + 0.005) {
        throw new BadRequestException(
          'Selected settlement amount is greater than the net outstanding account balance',
        );
      }

      const openDebitTargets = await this.getOpenDebitAllocationTargets(
        tx,
        businessId,
        account.id,
        { outletId },
      );
      const allocations = this.resolveLedgerPaymentAllocations(
        settledAmount,
        openDebitTargets,
        requestedAllocations,
      );
      const { paymentAllocations, discountAllocations } =
        this.splitCollectionAllocations(allocations, amount, discountAmount);

      const tenderEvidence = await this.resolveReceivedTenderEvidence(
        tx,
        businessId,
        outletId,
        method,
        body,
      );

      const cashSession =
        method === PaymentMethod.Cash
          ? await tx.cashSession.findFirst({
              where: {
                businessId,
                outletId,
                status: CashSessionStatus.Open,
              },
              orderBy: { openedAt: 'desc' },
            })
          : null;
      if (method === PaymentMethod.Cash && !cashSession) {
        throw new BadRequestException('Open a cash drawer before cash collection');
      }

      const receiptCount = await tx.paymentReceipt.count({ where: { businessId } });
      const receiptNumber =
        'LED-' + String(receiptCount + 1).padStart(6, '0') + '-' + Date.now();
      const settlementStatus =
        this.initialReceivedTenderSettlementStatus(method);
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          outletId,
          businessDayId: cashSession?.businessDayId ?? undefined,
          accountId: account.id,
          accountName: account.name,
          receiptNumber,
          source: PaymentSource.LedgerCollection,
          sourceReference: account.code,
          method,
          amount: this.toDecimal(amount),
          receivedAmount: this.toDecimal(amount),
          changeReturn: this.toDecimal(0),
          referenceNumber: tenderEvidence.referenceNumber || undefined,
          provider: tenderEvidence.provider || undefined,
          bankName: tenderEvidence.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus,
          receivedById: userId,
          receivedByName: actor.name,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: note || undefined,
          parts: {
            create: {
              method,
              channel: tenderEvidence.channel,
              amount: this.toDecimal(amount),
              referenceNumber: tenderEvidence.referenceNumber || undefined,
              provider: tenderEvidence.provider || undefined,
              acceptanceProfileId:
                tenderEvidence.acceptanceProfileId || undefined,
              merchantReference:
                tenderEvidence.merchantReference || undefined,
              terminalReference:
                tenderEvidence.terminalReference || undefined,
              bankName: tenderEvidence.bankName || undefined,
              bankAccountId: tenderEvidence.bankAccountId || undefined,
              chequeDate: tenderEvidence.chequeDate || undefined,
              chequeBranchName:
                tenderEvidence.chequeBranchName || undefined,
              settlementStatus,
            },
          },
        },
        include: { parts: true },
      });

      const paymentResult = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.DueCollection,
        sourceType: LedgerSourceType.PaymentReceipt,
        sourceId: payment.id,
        sourceReference: payment.receiptNumber,
        paymentReceiptId: payment.id,
        paymentMethod: method,
        handledByName: actor.name,
        amount,
        description: 'Due collection',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
      });

      const paymentAllocationRecords = await Promise.all(
        paymentAllocations.map((allocation) =>
          tx.ledgerEntryAllocation.create({
            data: {
              businessId,
              outletId,
              accountId: account.id,
              sourceEntryId: paymentResult.entry.id,
              targetEntryId: allocation.targetEntryId,
              amount: this.toDecimal(allocation.amount),
              note: allocation.note || undefined,
              createdById: userId,
              createdByName: actor.name,
            },
            include: {
              targetEntry: {
                select: {
                  id: true,
                  sourceReference: true,
                  description: true,
                },
              },
            },
          }),
        ),
      );

      let discountResult: { account: any; entry: any } | null = null;
      let discountAllocationRecords: any[] = [];
      if (discountAmount > 0) {
        discountResult = await this.createLedgerEntry(tx, {
          businessId,
          outletId,
          accountId: account.id,
          direction: LedgerEntryDirection.Credit,
          kind: LedgerEntryKind.ManualAdjustment,
          sourceType: LedgerSourceType.PaymentReceipt,
          sourceId: payment.id,
          sourceReference: `${payment.receiptNumber}-DISC`,
          amount: discountAmount,
          handledByName: actor.name,
          description: 'Collection settlement discount',
          note: discountReason,
          createdById: userId,
          createdByName: actor.name,
        });
        discountAllocationRecords = await Promise.all(
          discountAllocations.map((allocation) =>
            tx.ledgerEntryAllocation.create({
              data: {
                businessId,
                outletId,
                accountId: account.id,
                sourceEntryId: discountResult!.entry.id,
                targetEntryId: allocation.targetEntryId,
                amount: this.toDecimal(allocation.amount),
                note: discountReason,
                createdById: userId,
                createdByName: actor.name,
              },
              include: {
                targetEntry: {
                  select: {
                    id: true,
                    sourceReference: true,
                    description: true,
                  },
                },
              },
            }),
          ),
        );
      }

      const paymentEntry = await tx.ledgerEntry.findUnique({
        where: { id: paymentResult.entry.id },
        include: {
          allocationsAsSource: {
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
          allocationsAsTarget: true,
        },
      });
      const discountEntry = discountResult
        ? await tx.ledgerEntry.findUnique({
            where: { id: discountResult.entry.id },
            include: {
              allocationsAsSource: {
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
              allocationsAsTarget: true,
            },
          })
        : null;

      const finalAccount = discountResult?.account ?? paymentResult.account;
      await tx.ledgerAccount.update({
        where: { id: account.id },
        data: {
          lastContactedAt: new Date(),
          reminderCount: 0,
        },
      });
      await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'RECEIVABLE_COLLECTION_POSTED',
          actorUserId: userId,
          actorName: actor.name,
          reason: discountAmount > 0 ? discountReason : note || 'Receivable collection',
          beforeState: {
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          afterState: {
            currentBalance: this.serializeDecimal(finalAccount.currentBalance),
            receiptNumber: payment.receiptNumber,
            amountReceived: amount.toFixed(2),
            discountAmount: discountAmount.toFixed(2),
            settledAmount: settledAmount.toFixed(2),
          } as Prisma.InputJsonValue,
          metadata: {
            paymentMethod: method,
            referenceNumber: tenderEvidence.referenceNumber || null,
            provider: tenderEvidence.provider || null,
            bankName: tenderEvidence.bankName || null,
            bankAccountId: tenderEvidence.bankAccountId || null,
            channel: tenderEvidence.channel,
            discountMode,
            discountPercent: discountPercent || null,
            allocationCount: allocations.length,
            source: 'LEDGER_COLLECTIONS',
          } as Prisma.InputJsonValue,
        },
      });

      if (cashSession) {
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }

      const serializeAllocation = (allocation: any, source: 'PAYMENT' | 'DISCOUNT') => ({
        id: allocation.id,
        source,
        paymentEntryId: allocation.sourceEntryId,
        sourceEntryId: allocation.sourceEntryId,
        targetEntryId: allocation.targetEntryId,
        targetReference:
          allocation.targetEntry?.sourceReference ||
          allocation.targetEntry?.description ||
          allocation.targetEntryId,
        appliedAmount: this.serializeDecimal(allocation.amount),
        amount: this.serializeDecimal(allocation.amount),
      });

      return {
        paymentReceiptId: payment.id,
        receiptNumber: payment.receiptNumber,
        allocationStatus: 'Bill-wise receivable allocation completed.',
        allocations: [
          ...paymentAllocationRecords.map((allocation) => serializeAllocation(allocation, 'PAYMENT')),
          ...discountAllocationRecords.map((allocation) => serializeAllocation(allocation, 'DISCOUNT')),
        ],
        settlement: {
          selectedAmount: settledAmount.toFixed(2),
          receivedAmount: amount.toFixed(2),
          discountAmount: discountAmount.toFixed(2),
          discountMode,
          discountPercent: discountPercent ? discountPercent.toFixed(2) : null,
          discountReason: discountAmount > 0 ? discountReason : null,
        },
        account: this.serializeAccount(finalAccount),
        entry: this.serializeEntry(paymentEntry ?? paymentResult.entry),
        discountEntry: discountEntry ? this.serializeEntry(discountEntry) : null,
        payment: this.serializePayment(payment),
      };
    });

    const finance = await this.financeBridge.capturePaymentReceipt(
      businessId,
      committed.paymentReceiptId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason: discountAmount > 0
          ? `Ledger collection with governed settlement discount: ${discountReason}`
          : 'Ledger receivable collection committed',
      },
    );
    const { paymentReceiptId: _paymentReceiptId, ...result } = committed;
    return { ...result, finance };
  }

  async receiveCustomerAdvance(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: CustomerAdvanceReceiptDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.payment.collect',
    );
    const accountId = this.clean(body.accountId);
    const amount = this.parseMoney(body.amount, 'Advance amount', {
      allowZero: false,
    });
    const method = this.normalizeReceivedTenderMethod(body.method);
    const note = this.clean(body.note);
    const actor = await this.getUserIdentity(userId);

    if (!accountId) {
      throw new BadRequestException('Customer ledger account is required');
    }
    const committed = await this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(tx, `customer-advance:${businessId}:${accountId}`);
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) throw new NotFoundException('Customer ledger account not found');
      if (account.type !== LedgerAccountType.Customer) {
        throw new BadRequestException('Customer advances are only allowed for Customer ledger accounts');
      }
      if (account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Customer ledger account must be active');
      }

      const identity = await tx.partyLedgerIdentityLink.findUnique({
        where: { ledgerAccountId: account.id },
      });
      if (!identity || identity.identityType !== PartyLedgerIdentityType.CUSTOMER) {
        throw new BadRequestException(
          'Link this ledger account to the canonical Customer CRM identity before receiving an advance.',
        );
      }
      const customer = await tx.customer.findFirst({
        where: {
          id: identity.sourceEntityId,
          businessId,
          status: 'ACTIVE',
          mergedIntoCustomerId: null,
        },
        select: { id: true, displayName: true },
      });
      if (!customer) {
        throw new BadRequestException('The linked Customer CRM identity is not active');
      }

      const tenderEvidence = await this.resolveReceivedTenderEvidence(
        tx,
        businessId,
        outletId,
        method,
        body,
      );

      const cashSession =
        method === PaymentMethod.Cash
          ? await tx.cashSession.findFirst({
              where: { businessId, outletId, status: CashSessionStatus.Open },
              orderBy: { openedAt: 'desc' },
            })
          : null;
      if (method === PaymentMethod.Cash && !cashSession) {
        throw new BadRequestException('Open a cash drawer before receiving a cash advance');
      }

      const receiptCount = await tx.paymentReceipt.count({ where: { businessId } });
      const receiptNumber =
        'ADV-' + String(receiptCount + 1).padStart(6, '0') + '-' + Date.now();
      const settlementStatus =
        this.initialReceivedTenderSettlementStatus(method);
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          outletId,
          businessDayId: cashSession?.businessDayId ?? undefined,
          accountId: account.id,
          accountName: account.name,
          receiptNumber,
          source: PaymentSource.LedgerCollection,
          sourceReference: `ADVANCE:${account.code}`,
          method,
          amount: this.toDecimal(amount),
          receivedAmount: this.toDecimal(amount),
          changeReturn: this.toDecimal(0),
          referenceNumber: tenderEvidence.referenceNumber || undefined,
          provider: tenderEvidence.provider || undefined,
          bankName: tenderEvidence.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus,
          receivedById: userId,
          receivedByName: actor.name,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: note || undefined,
          parts: {
            create: {
              method,
              channel: tenderEvidence.channel,
              amount: this.toDecimal(amount),
              referenceNumber: tenderEvidence.referenceNumber || undefined,
              provider: tenderEvidence.provider || undefined,
              acceptanceProfileId:
                tenderEvidence.acceptanceProfileId || undefined,
              merchantReference:
                tenderEvidence.merchantReference || undefined,
              terminalReference:
                tenderEvidence.terminalReference || undefined,
              bankName: tenderEvidence.bankName || undefined,
              bankAccountId: tenderEvidence.bankAccountId || undefined,
              chequeDate: tenderEvidence.chequeDate || undefined,
              chequeBranchName:
                tenderEvidence.chequeBranchName || undefined,
              settlementStatus,
            },
          },
        },
        include: { parts: true },
      });

      const advanceResult = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.PaymentReceipt,
        sourceId: payment.id,
        sourceReference: payment.receiptNumber,
        paymentReceiptId: payment.id,
        paymentMethod: method,
        handledByName: actor.name,
        amount,
        description: 'Customer advance received',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });

      await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'CUSTOMER_ADVANCE_RECEIVED',
          actorUserId: userId,
          actorName: actor.name,
          reason: note || 'Customer advance received',
          beforeState: {
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          afterState: {
            currentBalance: this.serializeDecimal(advanceResult.account.currentBalance),
            advanceEntryId: advanceResult.entry.id,
            paymentReceiptId: payment.id,
            amount: amount.toFixed(2),
          } as Prisma.InputJsonValue,
          metadata: {
            paymentMethod: method,
            referenceNumber: tenderEvidence.referenceNumber || null,
            provider: tenderEvidence.provider || null,
            bankName: tenderEvidence.bankName || null,
            bankAccountId: tenderEvidence.bankAccountId || null,
            channel: tenderEvidence.channel,
            canonicalCustomerId: customer.id,
            source: 'AR_CUSTOMER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      if (cashSession) {
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }

      return {
        paymentReceiptId: payment.id,
        account: this.serializeAccount(advanceResult.account),
        entry: this.serializeEntry(advanceResult.entry),
        payment: this.serializePayment(payment),
        advance: {
          receivedAmount: amount.toFixed(2),
          unallocatedAmount: amount.toFixed(2),
          status: 'UNALLOCATED',
        },
      };
    });

    const finance = await this.financeBridge.capturePaymentReceipt(
      businessId,
      committed.paymentReceiptId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason: note || 'Customer advance received',
      },
    );
    const { paymentReceiptId: _paymentReceiptId, ...result } = committed;
    return { ...result, finance };
  }

  async allocateCustomerAdvance(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: CustomerAdvanceAllocationDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.payment.collect',
    );
    const accountId = this.clean(body.accountId);
    const sourceEntryId = this.clean(body.sourceEntryId);
    const requestedAllocations = this.parseAllocationRequests(body.allocations);
    const requestedAmount =
      body.amount === undefined || body.amount === null || body.amount === ''
        ? null
        : this.parseMoney(body.amount, 'Advance allocation amount', { allowZero: false });
    const note = this.clean(body.note);
    const actor = await this.getUserIdentity(userId);

    if (!accountId || !sourceEntryId) {
      throw new BadRequestException('Customer account and advance entry are required');
    }
    const allocationAmount =
      requestedAllocations.length > 0
        ? this.roundMoney(
            requestedAllocations.reduce((sum, row) => sum + row.amount, 0),
          )
        : requestedAmount;
    if (!allocationAmount || allocationAmount <= 0) {
      throw new BadRequestException('Advance allocation amount must be greater than 0');
    }
    if (
      requestedAmount !== null &&
      requestedAllocations.length > 0 &&
      this.roundMoney(requestedAmount) !== allocationAmount
    ) {
      throw new BadRequestException(
        'Advance allocation amount must exactly equal the manual allocation total.',
      );
    }

    const committed = await this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(tx, `customer-advance:${businessId}:${accountId}`);
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) throw new NotFoundException('Customer ledger account not found');
      if (account.type !== LedgerAccountType.Customer) {
        throw new BadRequestException('Advance allocation requires a Customer ledger account');
      }
      if (account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Customer ledger account must be active');
      }

      const sourceAdvance = await tx.ledgerEntry.findFirst({
        where: {
          id: sourceEntryId,
          businessId,
          outletId,
          accountId: account.id,
          direction: LedgerEntryDirection.Credit,
          kind: LedgerEntryKind.ManualAdjustment,
          description: 'Customer advance received',
          isVoided: false,
        },
        include: {
          allocationsAsSource: {
            include: {
              targetEntry: { select: { id: true, isVoided: true } },
            },
          },
        },
      });
      if (!sourceAdvance) {
        throw new BadRequestException('Active customer advance entry was not found');
      }
      const alreadyAllocated = sourceAdvance.allocationsAsSource.reduce(
        (sum, allocation) =>
          allocation.targetEntry?.isVoided
            ? sum
            : sum + this.toNumber(allocation.amount),
        0,
      );
      const availableAdvance = this.roundMoney(
        this.toNumber(sourceAdvance.creditAmount) - alreadyAllocated,
      );
      if (allocationAmount > availableAdvance) {
        throw new BadRequestException(
          `Advance allocation exceeds unallocated advance. Available: ${availableAdvance.toFixed(2)}`,
        );
      }

      const openDebitTargets = await this.getOpenDebitAllocationTargets(
        tx,
        businessId,
        account.id,
        { outletId },
      );
      const allocations = this.resolveLedgerPaymentAllocations(
        allocationAmount,
        openDebitTargets,
        requestedAllocations,
      );

      const audit = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'CUSTOMER_ADVANCE_ALLOCATED',
          actorUserId: userId,
          actorName: actor.name,
          reason: note || 'Customer advance allocated to receivable',
          beforeState: {
            sourceAdvanceEntryId: sourceAdvance.id,
            unallocatedAdvance: availableAdvance.toFixed(2),
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          metadata: {
            sourceAdvanceEntryId: sourceAdvance.id,
            amount: allocationAmount.toFixed(2),
            source: 'AR_CUSTOMER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      const sourceReference = `ADV-APPLY-${audit.id}`;
      const release = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        sourceId: audit.id,
        sourceReference,
        amount: allocationAmount,
        description: 'Customer advance release',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });
      const application = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        sourceId: audit.id,
        sourceReference,
        amount: allocationAmount,
        description: 'Customer advance application',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });

      await tx.ledgerEntryAllocation.create({
        data: {
          businessId,
          outletId,
          accountId: account.id,
          sourceEntryId: sourceAdvance.id,
          targetEntryId: release.entry.id,
          amount: this.toDecimal(allocationAmount),
          note: note || 'Advance released for receivable allocation',
          createdById: userId,
          createdByName: actor.name,
        },
      });
      const allocationRecords = await Promise.all(
        allocations.map((allocation) =>
          tx.ledgerEntryAllocation.create({
            data: {
              businessId,
              outletId,
              accountId: account.id,
              sourceEntryId: application.entry.id,
              targetEntryId: allocation.targetEntryId,
              amount: this.toDecimal(allocation.amount),
              note: allocation.note || note || undefined,
              createdById: userId,
              createdByName: actor.name,
            },
          }),
        ),
      );

      await tx.partyLedgerAuditEvent.update({
        where: { id: audit.id },
        data: {
          afterState: {
            releaseEntryId: release.entry.id,
            applicationEntryId: application.entry.id,
            currentBalance: this.serializeDecimal(application.account.currentBalance),
            remainingUnallocatedAdvance: this.roundMoney(
              availableAdvance - allocationAmount,
            ).toFixed(2),
          } as Prisma.InputJsonValue,
          metadata: {
            sourceAdvanceEntryId: sourceAdvance.id,
            releaseEntryId: release.entry.id,
            applicationEntryId: application.entry.id,
            amount: allocationAmount.toFixed(2),
            allocations: allocations.map((row, index) => ({
              allocationId: allocationRecords[index]?.id,
              targetEntryId: row.targetEntryId,
              targetReference: row.targetReference,
              amount: row.amount.toFixed(2),
            })),
            source: 'AR_CUSTOMER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      return {
        auditEventId: audit.id,
        account: this.serializeAccount(application.account),
        sourceAdvanceEntryId: sourceAdvance.id,
        releaseEntryId: release.entry.id,
        applicationEntryId: application.entry.id,
        allocatedAmount: allocationAmount.toFixed(2),
        remainingUnallocatedAdvance: this.roundMoney(
          availableAdvance - allocationAmount,
        ).toFixed(2),
        allocations: allocations.map((row, index) => ({
          id: allocationRecords[index]?.id,
          targetEntryId: row.targetEntryId,
          targetReference: row.targetReference,
          amount: row.amount.toFixed(2),
        })),
      };
    });

    const finance = await this.financeBridge.captureCustomerAdvanceApplication(
      businessId,
      committed.auditEventId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason: note || 'Customer advance allocated to receivable',
      },
    );
    return { ...committed, finance };
  }

  async reverseCustomerAdvanceAllocation(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: ReverseCustomerAdvanceAllocationDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.entry.void',
    );
    const originalAuditEventId = this.clean(body.allocationAuditEventId);
    const reason = this.clean(body.reason);
    if (!originalAuditEventId) {
      throw new BadRequestException('Advance allocation audit event is required');
    }
    if (reason.length < 5) {
      throw new BadRequestException('Advance allocation reversal reason must be at least 5 characters');
    }
    const actor = await this.getUserIdentity(userId);

    const committed = await this.prisma.$transaction(async (tx) => {
      const original = await tx.partyLedgerAuditEvent.findFirst({
        where: {
          id: originalAuditEventId,
          businessId,
          outletId,
          action: 'CUSTOMER_ADVANCE_ALLOCATED',
        },
      });
      if (!original || !original.ledgerAccountId) {
        throw new NotFoundException('Customer advance allocation audit event was not found');
      }
      await this.acquireTransactionAdvisoryLock(tx, `customer-advance:${businessId}:${original.ledgerAccountId}`);

      const priorReversals = await tx.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          ledgerAccountId: original.ledgerAccountId,
          action: 'CUSTOMER_ADVANCE_ALLOCATION_REVERSED',
        },
        select: { id: true, metadata: true },
      });
      const alreadyReversed = priorReversals.some((row) => {
        const metadata = row.metadata as Record<string, unknown> | null;
        return String(metadata?.originalAuditEventId ?? '') === original.id;
      });
      if (alreadyReversed) {
        throw new BadRequestException('Customer advance allocation is already reversed');
      }

      const metadata = (original.metadata ?? {}) as Record<string, unknown>;
      const releaseEntryId = this.clean(metadata.releaseEntryId);
      const applicationEntryId = this.clean(metadata.applicationEntryId);
      const amount = this.parseMoney(metadata.amount, 'Original advance allocation amount', {
        allowZero: false,
      });
      if (!releaseEntryId || !applicationEntryId) {
        throw new BadRequestException('Original advance allocation evidence is incomplete');
      }

      const entries = await tx.ledgerEntry.findMany({
        where: {
          businessId,
          outletId,
          accountId: original.ledgerAccountId,
          id: { in: [releaseEntryId, applicationEntryId] },
        },
      });
      if (entries.length !== 2) {
        throw new BadRequestException('Advance allocation ledger entries are incomplete');
      }
      if (entries.some((entry) => entry.isVoided)) {
        throw new BadRequestException('Advance allocation ledger entries are already voided');
      }

      const voidedAt = new Date();
      await tx.ledgerEntry.updateMany({
        where: { id: { in: [releaseEntryId, applicationEntryId] } },
        data: {
          isVoided: true,
          voidReason: reason,
          voidedAt,
          voidedById: userId,
          voidedByName: actor.name,
        },
      });
      const reversalAudit = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: original.ledgerAccountId,
          action: 'CUSTOMER_ADVANCE_ALLOCATION_REVERSED',
          actorUserId: userId,
          actorName: actor.name,
          reason,
          beforeState: {
            originalAuditEventId: original.id,
            releaseEntryId,
            applicationEntryId,
          } as Prisma.InputJsonValue,
          afterState: {
            releaseEntryVoided: true,
            applicationEntryVoided: true,
          } as Prisma.InputJsonValue,
          metadata: {
            originalAuditEventId: original.id,
            sourceAdvanceEntryId: metadata.sourceAdvanceEntryId ?? null,
            releaseEntryId,
            applicationEntryId,
            amount: amount.toFixed(2),
            source: 'AR_CUSTOMER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });
      return {
        auditEventId: reversalAudit.id,
        originalAuditEventId: original.id,
        accountId: original.ledgerAccountId,
        amount: amount.toFixed(2),
        releaseEntryId,
        applicationEntryId,
      };
    });

    const finance = await this.financeBridge.captureCustomerAdvanceApplication(
      businessId,
      committed.auditEventId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason,
      },
    );
    return { ...committed, finance };
  }

  async getCustomerAdvances(businessId: string, accountId: string, outletId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
      select: { id: true, type: true, status: true },
    });
    if (!account) throw new NotFoundException('Ledger account not found');
    if (account.type !== LedgerAccountType.Customer) {
      throw new BadRequestException('Customer advances are available only for Customer ledger accounts');
    }
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        businessId,
        outletId,
        accountId,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        description: 'Customer advance received',
      },
      include: {
        allocationsAsSource: {
          where: { outletId },
          include: {
            targetEntry: {
              select: { id: true, isVoided: true, sourceReference: true, description: true },
            },
          },
        },
      },
      orderBy: [{ isVoided: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
    const items = entries.map((entry) => {
      const receivedAmount = this.toNumber(entry.creditAmount);
      const allocatedAmount = entry.allocationsAsSource.reduce(
        (sum, allocation) => allocation.targetEntry?.isVoided
          ? sum
          : sum + this.toNumber(allocation.amount),
        0,
      );
      const unallocatedAmount = entry.isVoided
        ? 0
        : this.roundMoney(Math.max(0, receivedAmount - allocatedAmount));
      return {
        id: entry.id,
        sourceReference: entry.sourceReference,
        receivedAt: entry.createdAt,
        receivedAmount: receivedAmount.toFixed(2),
        allocatedAmount: this.roundMoney(allocatedAmount).toFixed(2),
        unallocatedAmount: unallocatedAmount.toFixed(2),
        status: entry.isVoided
          ? 'VOIDED'
          : unallocatedAmount <= 0
            ? 'FULLY_ALLOCATED'
            : allocatedAmount > 0
              ? 'PARTIALLY_ALLOCATED'
              : 'UNALLOCATED',
        note: entry.note,
        isVoided: entry.isVoided,
      };
    });
    return {
      accountId,
      items,
      summary: {
        unallocatedAmount: this.roundMoney(
          items.reduce((sum, item) => sum + this.toNumber(item.unallocatedAmount), 0),
        ).toFixed(2),
        activeAdvanceCount: items.filter((item) => !item.isVoided && this.toNumber(item.unallocatedAmount) > 0).length,
      },
    };
  }

  async getReceivableWriteOffs(businessId: string, accountId: string, outletId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
      select: { id: true, type: true },
    });
    if (!account) throw new NotFoundException('Ledger account not found');
    if (account.type !== LedgerAccountType.Customer) {
      throw new BadRequestException('Receivable write-offs are available only for Customer ledger accounts');
    }
    const events = await this.prisma.partyLedgerAuditEvent.findMany({
      where: {
        businessId,
        outletId,
        ledgerAccountId: accountId,
        action: {
          in: [
            'AR_WRITE_OFF_REQUESTED',
            'AR_WRITE_OFF_APPROVED',
            'AR_WRITE_OFF_REJECTED',
            'AR_WRITE_OFF_REVERSED',
          ],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    const decisions = events.filter((event) => event.action !== 'AR_WRITE_OFF_REQUESTED');
    const requests = events.filter((event) => event.action === 'AR_WRITE_OFF_REQUESTED');
    const items = requests.map((request) => {
      const requestMetadata = (request.metadata ?? {}) as Record<string, unknown>;
      const related = decisions.filter((event) => {
        const metadata = (event.metadata ?? {}) as Record<string, unknown>;
        return String(metadata.requestAuditEventId ?? '') === request.id;
      });
      const approved = related.find((event) => event.action === 'AR_WRITE_OFF_APPROVED');
      const rejected = related.find((event) => event.action === 'AR_WRITE_OFF_REJECTED');
      const reversed = related.find((event) => event.action === 'AR_WRITE_OFF_REVERSED');
      const approvalMetadata = (approved?.metadata ?? {}) as Record<string, unknown>;
      return {
        requestAuditEventId: request.id,
        requestedAt: request.createdAt,
        requestedBy: request.actorName,
        reason: request.reason,
        amount: String(requestMetadata.amount ?? '0.00'),
        allocations: Array.isArray(requestMetadata.allocations) ? requestMetadata.allocations : [],
        status: reversed
          ? 'REVERSED'
          : approved
            ? 'APPROVED'
            : rejected
              ? 'REJECTED'
              : 'PENDING',
        approvalAuditEventId: approved?.id ?? null,
        writeOffEntryId: approvalMetadata.writeOffEntryId ?? null,
        approvedAt: approved?.createdAt ?? null,
        approvedBy: approved?.actorName ?? null,
        rejectedAt: rejected?.createdAt ?? null,
        rejectedBy: rejected?.actorName ?? null,
        reversedAt: reversed?.createdAt ?? null,
        reversedBy: reversed?.actorName ?? null,
      };
    });
    return {
      accountId,
      items,
      summary: {
        pending: items.filter((item) => item.status === 'PENDING').length,
        approved: items.filter((item) => item.status === 'APPROVED').length,
        rejected: items.filter((item) => item.status === 'REJECTED').length,
        reversed: items.filter((item) => item.status === 'REVERSED').length,
      },
    };
  }

  private async ensureBadDebtExpenseRole(
    tx: Prisma.TransactionClient,
    businessId: string,
    actor: { userId: string; name: string },
  ) {
    const existing = await tx.financeAccountRoleMap.findFirst({
      where: {
        businessId,
        roleKey: FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE,
        isActive: true,
      },
      include: { account: true },
    });
    if (existing) {
      if (
        existing.account.status !== 'ACTIVE' ||
        !existing.account.isPostingAccount ||
        existing.account.class !== FinanceAccountClass.EXPENSE ||
        existing.account.normalBalance !== FinanceNormalBalance.DEBIT
      ) {
        throw new BadRequestException('Bad Debt Expense Finance role is mapped to an invalid account');
      }
      return existing;
    }

    const parent = await tx.financeAccount.findFirst({
      where: {
        businessId,
        code: '6000',
        class: FinanceAccountClass.EXPENSE,
        isPostingAccount: false,
      },
      select: { id: true },
    });
    let account = await tx.financeAccount.findFirst({
      where: { businessId, code: '6550' },
    });
    if (account) {
      if (
        account.class !== FinanceAccountClass.EXPENSE ||
        account.normalBalance !== FinanceNormalBalance.DEBIT ||
        !account.isPostingAccount
      ) {
        throw new BadRequestException(
          'Finance account code 6550 already exists with an incompatible definition. Map BAD_DEBT_EXPENSE manually before approving a write-off.',
        );
      }
      if (account.status !== 'ACTIVE') {
        account = await tx.financeAccount.update({
          where: { id: account.id },
          data: {
            status: 'ACTIVE',
            archivedAt: null,
            archivedReason: null,
            updatedById: actor.userId,
            updatedByName: actor.name,
          },
        });
      }
    } else {
      account = await tx.financeAccount.create({
        data: {
          businessId,
          code: '6550',
          name: 'Bad Debt Expense',
          class: FinanceAccountClass.EXPENSE,
          normalBalance: FinanceNormalBalance.DEBIT,
          cashFlowClass: FinanceCashFlowClass.NON_CASH,
          parentId: parent?.id,
          isPostingAccount: true,
          allowManualPosting: false,
          description: 'Governed accounts-receivable write-off / bad debt expense.',
          createdById: actor.userId,
          createdByName: actor.name,
          updatedById: actor.userId,
          updatedByName: actor.name,
        },
      });
    }

    const mapping = await tx.financeAccountRoleMap.create({
      data: {
        businessId,
        roleKey: FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE,
        accountId: account.id,
        description: 'Governed accounts-receivable write-off / bad debt expense.',
        createdById: actor.userId,
        createdByName: actor.name,
        updatedById: actor.userId,
        updatedByName: actor.name,
      },
      include: { account: true },
    });
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: 'FINANCE_ACCOUNT_ROLE_MAP',
        entityId: mapping.id,
        action: 'AR_BAD_DEBT_ROLE_PROVISIONED',
        actorUserId: actor.userId,
        actorName: actor.name,
        reason: 'Provision canonical Bad Debt Expense role for governed AR write-off',
        afterState: {
          roleKey: FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE,
          accountId: account.id,
          accountCode: account.code,
        } as Prisma.InputJsonValue,
      },
    });
    return mapping;
  }

  async requestReceivableWriteOff(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: ReceivableWriteOffRequestDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.adjustment.create',
    );
    const accountId = this.clean(body.accountId);
    const reason = this.clean(body.reason);
    const requestedAllocations = this.parseAllocationRequests(body.allocations);
    const requestedAmount = this.parseMoney(body.amount, 'Write-off amount', { allowZero: false });
    if (!accountId) throw new BadRequestException('Customer ledger account is required');
    if (reason.length < 8) {
      throw new BadRequestException('Write-off request reason must be at least 8 characters');
    }
    const actor = await this.getUserIdentity(userId);
    return this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(tx, `ar-writeoff:${businessId}:${accountId}`);
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) throw new NotFoundException('Customer ledger account not found');
      if (account.type !== LedgerAccountType.Customer || account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Write-off requires an active Customer ledger account');
      }
      const identity = await tx.partyLedgerIdentityLink.findUnique({
        where: { ledgerAccountId: account.id },
      });
      if (!identity || identity.identityType !== PartyLedgerIdentityType.CUSTOMER) {
        throw new BadRequestException(
          'Link this ledger account to the canonical Customer CRM identity before requesting a write-off.',
        );
      }
      const customer = await tx.customer.findFirst({
        where: {
          id: identity.sourceEntityId,
          businessId,
          status: 'ACTIVE',
          mergedIntoCustomerId: null,
        },
        select: { id: true },
      });
      if (!customer) throw new BadRequestException('The linked Customer CRM identity is not active');

      const openTargets = await this.getOpenDebitAllocationTargets(
        tx,
        businessId,
        account.id,
        { outletId },
      );
      const allocations = this.resolveLedgerPaymentAllocations(
        requestedAmount,
        openTargets,
        requestedAllocations,
      );
      const pending = await tx.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: { in: ['AR_WRITE_OFF_REQUESTED', 'AR_WRITE_OFF_APPROVED', 'AR_WRITE_OFF_REJECTED'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      const pendingRequests = pending.filter((event) => {
        if (event.action !== 'AR_WRITE_OFF_REQUESTED') return false;
        const decided = pending.some((decision) => {
          if (decision.action === 'AR_WRITE_OFF_REQUESTED') return false;
          const metadata = (decision.metadata ?? {}) as Record<string, unknown>;
          return String(metadata.requestAuditEventId ?? '') === event.id;
        });
        return !decided;
      });
      if (pendingRequests.length > 0) {
        throw new BadRequestException('This customer already has a pending write-off request. Review it before creating another.');
      }
      const request = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'AR_WRITE_OFF_REQUESTED',
          actorUserId: userId,
          actorName: actor.name,
          reason,
          beforeState: {
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          metadata: {
            amount: requestedAmount.toFixed(2),
            allocations: allocations.map((row) => ({
              targetEntryId: row.targetEntryId,
              targetReference: row.targetReference,
              amount: row.amount.toFixed(2),
            })),
            source: 'AR_GOVERNED_WRITE_OFF',
          } as Prisma.InputJsonValue,
        },
      });
      return {
        requestAuditEventId: request.id,
        accountId: account.id,
        amount: requestedAmount.toFixed(2),
        status: 'PENDING',
        allocations,
      };
    });
  }

  async approveReceivableWriteOff(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    requestAuditEventId: string,
    body: ReceivableWriteOffDecisionDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.entry.void',
    );
    const requestId = this.clean(requestAuditEventId);
    const reason = this.clean(body.reason);
    if (!requestId) throw new BadRequestException('Write-off request is required');
    if (reason.length < 5) throw new BadRequestException('Approval reason must be at least 5 characters');
    const actor = await this.getUserIdentity(userId);

    const committed = await this.prisma.$transaction(async (tx) => {
      const request = await tx.partyLedgerAuditEvent.findFirst({
        where: { id: requestId, businessId, outletId, action: 'AR_WRITE_OFF_REQUESTED' },
      });
      if (!request?.ledgerAccountId) throw new NotFoundException('Write-off request was not found');
      await this.acquireTransactionAdvisoryLock(tx, `ar-writeoff:${businessId}:${request.ledgerAccountId}`);
      const decisions = await tx.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          ledgerAccountId: request.ledgerAccountId,
          action: { in: ['AR_WRITE_OFF_APPROVED', 'AR_WRITE_OFF_REJECTED'] },
        },
      });
      const existingDecision = decisions.find((event) => {
        const metadata = (event.metadata ?? {}) as Record<string, unknown>;
        return String(metadata.requestAuditEventId ?? '') === request.id;
      });
      if (existingDecision) throw new BadRequestException('Write-off request is already decided');
      if (
        request.actorUserId === userId &&
        String(userRole || '').trim().toUpperCase() !== UserRole.OWNER
      ) {
        throw new BadRequestException('The requester cannot approve their own write-off. An Owner may self-approve for a single-owner business.');
      }

      const account = await tx.ledgerAccount.findFirst({
        where: { id: request.ledgerAccountId, businessId },
      });
      if (!account || account.type !== LedgerAccountType.Customer || account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Write-off account is not an active Customer account');
      }
      const identity = await tx.partyLedgerIdentityLink.findUnique({
        where: { ledgerAccountId: account.id },
      });
      if (!identity || identity.identityType !== PartyLedgerIdentityType.CUSTOMER) {
        throw new BadRequestException('Write-off account is not linked to canonical Customer CRM identity');
      }
      const customer = await tx.customer.findFirst({
        where: { id: identity.sourceEntityId, businessId, status: 'ACTIVE', mergedIntoCustomerId: null },
        select: { id: true },
      });
      if (!customer) throw new BadRequestException('The linked Customer CRM identity is not active');

      const metadata = (request.metadata ?? {}) as Record<string, unknown>;
      const amount = this.parseMoney(metadata.amount, 'Write-off request amount', { allowZero: false });
      const requested = Array.isArray(metadata.allocations)
        ? metadata.allocations.map((row: any) => ({
            targetEntryId: this.clean(row?.targetEntryId),
            amount: this.parseMoney(row?.amount, 'Write-off allocation amount', { allowZero: false }),
            note: this.clean(row?.targetReference),
          }))
        : [];
      if (requested.length === 0) throw new BadRequestException('Write-off request allocation evidence is incomplete');
      const openTargets = await this.getOpenDebitAllocationTargets(
        tx,
        businessId,
        account.id,
        { outletId },
      );
      const allocations = this.resolveLedgerPaymentAllocations(amount, openTargets, requested);
      await this.ensureBadDebtExpenseRole(tx, businessId, { userId, name: actor.name });

      const sourceReference = `AR-WO-${request.id}`;
      const writeOff = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        sourceId: request.id,
        sourceReference,
        amount,
        description: 'Accounts receivable write-off',
        note: reason,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });
      const allocationRecords = await Promise.all(
        allocations.map((allocation) =>
          tx.ledgerEntryAllocation.create({
            data: {
              businessId,
              outletId,
              accountId: account.id,
              sourceEntryId: writeOff.entry.id,
              targetEntryId: allocation.targetEntryId,
              amount: this.toDecimal(allocation.amount),
              note: allocation.note || reason,
              createdById: userId,
              createdByName: actor.name,
            },
          }),
        ),
      );
      const approval = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'AR_WRITE_OFF_APPROVED',
          actorUserId: userId,
          actorName: actor.name,
          reason,
          beforeState: {
            requestAuditEventId: request.id,
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          afterState: {
            writeOffEntryId: writeOff.entry.id,
            currentBalance: this.serializeDecimal(writeOff.account.currentBalance),
          } as Prisma.InputJsonValue,
          metadata: {
            requestAuditEventId: request.id,
            writeOffEntryId: writeOff.entry.id,
            amount: amount.toFixed(2),
            allocations: allocations.map((row, index) => ({
              allocationId: allocationRecords[index]?.id,
              targetEntryId: row.targetEntryId,
              targetReference: row.targetReference,
              amount: row.amount.toFixed(2),
            })),
            source: 'AR_GOVERNED_WRITE_OFF',
          } as Prisma.InputJsonValue,
        },
      });
      return {
        auditEventId: approval.id,
        requestAuditEventId: request.id,
        approvalAuditEventId: approval.id,
        writeOffEntryId: writeOff.entry.id,
        amount: amount.toFixed(2),
        account: this.serializeAccount(writeOff.account),
        status: 'APPROVED',
      };
    });
    const finance = await this.financeBridge.captureReceivableWriteOff(
      businessId,
      committed.auditEventId,
      { actorUserId: userId, actorName: actor.name, reason },
    );
    return { ...committed, finance };
  }

  async rejectReceivableWriteOff(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    requestAuditEventId: string,
    body: ReceivableWriteOffDecisionDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.entry.void',
    );
    const requestId = this.clean(requestAuditEventId);
    const reason = this.clean(body.reason);
    if (!requestId) throw new BadRequestException('Write-off request is required');
    if (reason.length < 5) throw new BadRequestException('Rejection reason must be at least 5 characters');
    const actor = await this.getUserIdentity(userId);
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.partyLedgerAuditEvent.findFirst({
        where: { id: requestId, businessId, outletId, action: 'AR_WRITE_OFF_REQUESTED' },
      });
      if (!request?.ledgerAccountId) throw new NotFoundException('Write-off request was not found');
      await this.acquireTransactionAdvisoryLock(tx, `ar-writeoff:${businessId}:${request.ledgerAccountId}`);
      const decisions = await tx.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          ledgerAccountId: request.ledgerAccountId,
          action: { in: ['AR_WRITE_OFF_APPROVED', 'AR_WRITE_OFF_REJECTED'] },
        },
      });
      if (decisions.some((event) => {
        const metadata = (event.metadata ?? {}) as Record<string, unknown>;
        return String(metadata.requestAuditEventId ?? '') === request.id;
      })) {
        throw new BadRequestException('Write-off request is already decided');
      }
      const rejection = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: request.ledgerAccountId,
          action: 'AR_WRITE_OFF_REJECTED',
          actorUserId: userId,
          actorName: actor.name,
          reason,
          metadata: {
            requestAuditEventId: request.id,
            amount: ((request.metadata ?? {}) as Record<string, unknown>).amount ?? null,
            source: 'AR_GOVERNED_WRITE_OFF',
          } as Prisma.InputJsonValue,
        },
      });
      return {
        requestAuditEventId: request.id,
        rejectionAuditEventId: rejection.id,
        status: 'REJECTED',
      };
    });
  }

  async reverseReceivableWriteOff(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    approvalAuditEventId: string,
    body: ReceivableWriteOffReversalDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.entry.void',
    );
    const approvalId = this.clean(approvalAuditEventId);
    const reason = this.clean(body.reason);
    if (!approvalId) throw new BadRequestException('Write-off approval is required');
    if (reason.length < 5) throw new BadRequestException('Write-off reversal reason must be at least 5 characters');
    const actor = await this.getUserIdentity(userId);

    const committed = await this.prisma.$transaction(async (tx) => {
      const approval = await tx.partyLedgerAuditEvent.findFirst({
        where: { id: approvalId, businessId, outletId, action: 'AR_WRITE_OFF_APPROVED' },
      });
      if (!approval?.ledgerAccountId) throw new NotFoundException('Approved write-off was not found');
      await this.acquireTransactionAdvisoryLock(tx, `ar-writeoff:${businessId}:${approval.ledgerAccountId}`);
      const metadata = (approval.metadata ?? {}) as Record<string, unknown>;
      const requestAuditEventId = this.clean(metadata.requestAuditEventId);
      const writeOffEntryId = this.clean(metadata.writeOffEntryId);
      const amount = this.parseMoney(metadata.amount, 'Approved write-off amount', { allowZero: false });
      if (!requestAuditEventId || !writeOffEntryId) {
        throw new BadRequestException('Approved write-off evidence is incomplete');
      }
      const reversals = await tx.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          ledgerAccountId: approval.ledgerAccountId,
          action: 'AR_WRITE_OFF_REVERSED',
        },
      });
      if (reversals.some((event) => {
        const row = (event.metadata ?? {}) as Record<string, unknown>;
        return String(row.approvalAuditEventId ?? '') === approval.id;
      })) {
        throw new BadRequestException('This write-off is already reversed');
      }
      const entry = await tx.ledgerEntry.findFirst({
        where: {
          id: writeOffEntryId,
          businessId,
          outletId,
          accountId: approval.ledgerAccountId,
          direction: LedgerEntryDirection.Credit,
          kind: LedgerEntryKind.ManualAdjustment,
          description: 'Accounts receivable write-off',
        },
      });
      if (!entry) throw new BadRequestException('Write-off ledger entry was not found');
      if (entry.isVoided) throw new BadRequestException('Write-off ledger entry is already reversed/voided');

      const account = await tx.ledgerAccount.findFirst({
        where: { id: approval.ledgerAccountId, businessId },
      });
      if (!account) throw new NotFoundException('Customer ledger account not found');
      const voidedAt = new Date();
      await tx.ledgerEntry.update({
        where: { id: entry.id },
        data: {
          isVoided: true,
          voidReason: reason,
          voidedAt,
          voidedById: userId,
          voidedByName: actor.name,
        },
      });
      const reversal = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        kind: LedgerEntryKind.Void,
        sourceType: LedgerSourceType.Manual,
        sourceId: entry.id,
        sourceReference: `VOID-${entry.sourceReference || entry.id}`,
        amount,
        description: 'Receivable write-off reversal',
        note: reason,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });
      const reversalAudit = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'AR_WRITE_OFF_REVERSED',
          actorUserId: userId,
          actorName: actor.name,
          reason,
          beforeState: {
            approvalAuditEventId: approval.id,
            writeOffEntryId: entry.id,
          } as Prisma.InputJsonValue,
          afterState: {
            writeOffEntryVoided: true,
            reversalEntryId: reversal.entry.id,
            currentBalance: this.serializeDecimal(reversal.account.currentBalance),
          } as Prisma.InputJsonValue,
          metadata: {
            requestAuditEventId,
            approvalAuditEventId: approval.id,
            writeOffEntryId: entry.id,
            reversalEntryId: reversal.entry.id,
            amount: amount.toFixed(2),
            source: 'AR_GOVERNED_WRITE_OFF',
          } as Prisma.InputJsonValue,
        },
      });
      return {
        auditEventId: reversalAudit.id,
        requestAuditEventId,
        approvalAuditEventId: approval.id,
        writeOffEntryId: entry.id,
        reversalEntryId: reversal.entry.id,
        amount: amount.toFixed(2),
        account: this.serializeAccount(reversal.account),
        status: 'REVERSED',
      };
    });
    const finance = await this.financeBridge.captureReceivableWriteOff(
      businessId,
      committed.auditEventId,
      { actorUserId: userId, actorName: actor.name, reason },
    );
    return { ...committed, finance };
  }

  async receiveSupplierAdvance(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: SupplierAdvanceReceiptDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.supplierPayment.create',
    );
    const accountId = this.clean(body.accountId);
    const amount = this.parseMoney(body.amount, 'Supplier advance amount', {
      allowZero: false,
    });
    const method = this.normalizePaymentMethod(body.method);
    const note = this.clean(body.note);
    const actor = await this.getUserIdentity(userId);

    if (!accountId) {
      throw new BadRequestException('Supplier ledger account is required');
    }

    const committed = await this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(
        tx,
        `supplier-advance:${businessId}:${accountId}`,
      );

      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Supplier ledger account not found');
      }
      if (account.type !== LedgerAccountType.Supplier) {
        throw new BadRequestException(
          'Supplier advances are only allowed for Supplier ledger accounts',
        );
      }
      if (account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Supplier ledger account must be active');
      }

      const identity = await tx.partyLedgerIdentityLink.findFirst({
        where: {
          businessId,
          ledgerAccountId: account.id,
          identityType: PartyLedgerIdentityType.SUPPLIER,
        },
        select: { sourceEntityId: true },
      });
      if (!identity?.sourceEntityId) {
        throw new BadRequestException(
          'Link this ledger account to the canonical Procurement supplier before paying an advance.',
        );
      }

      const supplier = await tx.inventorySupplier.findFirst({
        where: {
          id: identity.sourceEntityId,
          businessId,
          isActive: true,
        },
        include: {
          procurementProfile: {
            select: { status: true, vendorCode: true },
          },
        },
      });
      if (
        !supplier ||
        !supplier.procurementProfile ||
        String(supplier.procurementProfile.status) !== 'ACTIVE'
      ) {
        throw new BadRequestException(
          'The linked Procurement supplier/vendor profile must be active before paying an advance.',
        );
      }

      const tenderEvidence = await this.resolveSupplierOutboundEvidence(
        tx,
        businessId,
        method,
        body,
      );

      const cashSession =
        method === PaymentMethod.Cash
          ? await tx.cashSession.findFirst({
              where: {
                businessId,
                outletId,
                status: CashSessionStatus.Open,
              },
              orderBy: { openedAt: 'desc' },
            })
          : null;
      if (method === PaymentMethod.Cash && !cashSession) {
        throw new BadRequestException(
          'Open a cash drawer before paying a cash supplier advance',
        );
      }

      const voucherCount = await tx.paymentReceipt.count({
        where: { businessId, source: PaymentSource.SupplierPayment },
      });
      const voucherNumber =
        'SADV-' +
        new Date().toISOString().slice(0, 10).replace(/-/g, '') +
        '-' +
        String(voucherCount + 1).padStart(5, '0');

      const settlementStatus = PaymentSettlementStatus.NotRequired;
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          outletId,
          businessDayId: cashSession?.businessDayId ?? undefined,
          accountId: account.id,
          accountName: account.name,
          receiptNumber: voucherNumber,
          source: PaymentSource.SupplierPayment,
          sourceReference: `SUPPLIER_ADVANCE:${account.code}`,
          method,
          amount: this.toDecimal(amount),
          receivedAmount: this.toDecimal(amount),
          changeReturn: this.toDecimal(0),
          referenceNumber: tenderEvidence.referenceNumber || undefined,
          bankName: tenderEvidence.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus,
          receivedById: userId,
          receivedByName: actor.name,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: note || undefined,
          parts: {
            create: {
              method,
              channel: tenderEvidence.channel,
              amount: this.toDecimal(amount),
              referenceNumber: tenderEvidence.referenceNumber || undefined,
              bankName: tenderEvidence.bankName || undefined,
              bankAccountId: tenderEvidence.bankAccountId || undefined,
              chequeDate: tenderEvidence.chequeDate || undefined,
              chequeBranchName: tenderEvidence.chequeBranchName || undefined,
              settlementStatus,
            },
          },
        },
        include: { parts: true },
      });

      const advanceResult = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.PaymentReceipt,
        sourceId: payment.id,
        sourceReference: voucherNumber,
        paymentReceiptId: payment.id,
        paymentMethod: method,
        handledByName: actor.name,
        amount,
        description: 'Supplier advance paid',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });

      if (cashSession) {
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: cashSession.id,
            direction: CashMovementDirection.CashOut,
            source: PaymentSource.SupplierPayment,
            sourceReference: voucherNumber,
            amount: this.toDecimal(amount),
            note: note || `Supplier advance ${voucherNumber}`,
            userId,
            userName: actor.name,
          },
        });
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }

      await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'SUPPLIER_ADVANCE_PAID',
          actorUserId: userId,
          actorName: actor.name,
          reason: note || 'Supplier advance paid',
          beforeState: {
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          afterState: {
            currentBalance: this.serializeDecimal(advanceResult.account.currentBalance),
            advanceEntryId: advanceResult.entry.id,
            paymentReceiptId: payment.id,
            amount: amount.toFixed(2),
          } as Prisma.InputJsonValue,
          metadata: {
            paymentMethod: method,
            referenceNumber: tenderEvidence.referenceNumber || null,
            sourceBankAccountId: tenderEvidence.bankAccountId,
            sourceBankName: tenderEvidence.bankName,
            sourceBankLabel: tenderEvidence.sourceBankLabel,
            chequeDate: tenderEvidence.chequeDate?.toISOString() ?? null,
            canonicalSupplierId: supplier.id,
            vendorCode: supplier.procurementProfile.vendorCode,
            source: 'AP_SUPPLIER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      return {
        paymentReceiptId: payment.id,
        voucherNumber,
        account: this.serializeAccount(advanceResult.account),
        entry: this.serializeEntry(advanceResult.entry),
        payment: this.serializePayment(payment),
        advance: {
          paidAmount: amount.toFixed(2),
          unallocatedAmount: amount.toFixed(2),
          status: 'UNALLOCATED',
        },
      };
    });

    const finance = await this.financeBridge.capturePaymentReceipt(
      businessId,
      committed.paymentReceiptId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason: note || 'Supplier advance paid',
      },
    );

    const { paymentReceiptId: _paymentReceiptId, ...result } = committed;
    return { ...result, finance };
  }

  async allocateSupplierAdvance(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: SupplierAdvanceAllocationDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.supplierPayment.create',
    );
    const accountId = this.clean(body.accountId);
    const sourceEntryId = this.clean(body.sourceEntryId);
    const requestedAllocations = this.parseAllocationRequests(body.allocations);
    const requestedAmount =
      body.amount === undefined || body.amount === null || body.amount === ''
        ? null
        : this.parseMoney(body.amount, 'Supplier advance allocation amount', {
            allowZero: false,
          });
    const note = this.clean(body.note);
    const actor = await this.getUserIdentity(userId);

    if (!accountId || !sourceEntryId) {
      throw new BadRequestException(
        'Supplier account and supplier advance entry are required',
      );
    }

    const allocationAmount =
      requestedAllocations.length > 0
        ? this.roundMoney(
            requestedAllocations.reduce((sum, row) => sum + row.amount, 0),
          )
        : requestedAmount;

    if (!allocationAmount || allocationAmount <= 0) {
      throw new BadRequestException(
        'Supplier advance allocation amount must be greater than 0',
      );
    }

    if (
      requestedAmount !== null &&
      requestedAllocations.length > 0 &&
      this.roundMoney(requestedAmount) !== allocationAmount
    ) {
      throw new BadRequestException(
        'Supplier advance allocation amount must exactly equal the manual allocation total.',
      );
    }

    const committed = await this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(
        tx,
        `supplier-advance:${businessId}:${accountId}`,
      );

      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Supplier ledger account not found');
      }
      if (account.type !== LedgerAccountType.Supplier) {
        throw new BadRequestException(
          'Supplier advance allocation requires a Supplier ledger account',
        );
      }
      if (account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Supplier ledger account must be active');
      }

      const identity = await tx.partyLedgerIdentityLink.findFirst({
        where: {
          businessId,
          ledgerAccountId: account.id,
          identityType: PartyLedgerIdentityType.SUPPLIER,
        },
        select: { sourceEntityId: true },
      });
      if (!identity?.sourceEntityId) {
        throw new BadRequestException(
          'Supplier account is not linked to the canonical Procurement supplier.',
        );
      }

      const sourceAdvance = await tx.ledgerEntry.findFirst({
        where: {
          id: sourceEntryId,
          businessId,
          outletId,
          accountId: account.id,
          direction: LedgerEntryDirection.Credit,
          kind: LedgerEntryKind.ManualAdjustment,
          description: 'Supplier advance paid',
          isVoided: false,
        },
        include: {
          allocationsAsSource: {
            include: {
              targetEntry: {
                select: { id: true, isVoided: true },
              },
            },
          },
        },
      });

      if (!sourceAdvance) {
        throw new BadRequestException(
          'Active supplier advance entry was not found',
        );
      }

      const alreadyAllocated = sourceAdvance.allocationsAsSource.reduce(
        (sum, allocation) =>
          allocation.targetEntry?.isVoided
            ? sum
            : sum + this.toNumber(allocation.amount),
        0,
      );
      const availableAdvance = this.roundMoney(
        this.toNumber(sourceAdvance.creditAmount) - alreadyAllocated,
      );

      if (allocationAmount > availableAdvance + 0.005) {
        throw new BadRequestException(
          `Supplier advance allocation exceeds unallocated advance. Available: ${availableAdvance.toFixed(2)}`,
        );
      }

      const approvedBills = await tx.procurementSupplierBill.findMany({
        where: {
          businessId,
          outletId,
          supplierId: identity.sourceEntityId,
          status: ProcurementSupplierBillStatus.APPROVED,
        },
        select: {
          id: true,
          financeHandoff: {
            select: { status: true },
          },
        },
      });

      const financeReadyBillIds = approvedBills
        .filter(
          (bill) => String(bill.financeHandoff?.status ?? '') === 'POSTED',
        )
        .map((bill) => bill.id);

      if (financeReadyBillIds.length === 0) {
        throw new BadRequestException(
          'No Finance-posted approved supplier obligations are available for advance allocation.',
        );
      }

      const openTargets = await this.getOpenDebitAllocationTargets(
        tx,
        businessId,
        account.id,
        {
          outletId,
          kinds: [LedgerEntryKind.SupplierPurchase],
          sourceType: LedgerSourceType.SupplierBill,
          sourceIds: financeReadyBillIds,
        },
      );

      const allocations = this.resolveLedgerPaymentAllocations(
        allocationAmount,
        openTargets,
        requestedAllocations,
      );

      const audit = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'SUPPLIER_ADVANCE_ALLOCATED',
          actorUserId: userId,
          actorName: actor.name,
          reason: note || 'Supplier advance allocated to payable',
          beforeState: {
            sourceAdvanceEntryId: sourceAdvance.id,
            unallocatedAdvance: availableAdvance.toFixed(2),
            currentBalance: this.serializeDecimal(account.currentBalance),
          } as Prisma.InputJsonValue,
          metadata: {
            sourceAdvanceEntryId: sourceAdvance.id,
            amount: allocationAmount.toFixed(2),
            canonicalSupplierId: identity.sourceEntityId,
            source: 'AP_SUPPLIER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      const sourceReference = `SADV-APPLY-${audit.id}`;

      const release = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        sourceId: audit.id,
        sourceReference,
        amount: allocationAmount,
        description: 'Supplier advance release',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });

      const application = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        sourceId: audit.id,
        sourceReference,
        amount: allocationAmount,
        description: 'Supplier advance application',
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
        allowNegativeBalance: true,
      });

      await tx.ledgerEntryAllocation.create({
        data: {
          businessId,
          outletId,
          accountId: account.id,
          sourceEntryId: sourceAdvance.id,
          targetEntryId: release.entry.id,
          amount: this.toDecimal(allocationAmount),
          note: note || 'Supplier advance released for payable allocation',
          createdById: userId,
          createdByName: actor.name,
        },
      });

      const allocationRecords = await Promise.all(
        allocations.map((allocation) =>
          tx.ledgerEntryAllocation.create({
            data: {
              businessId,
              outletId,
              accountId: account.id,
              sourceEntryId: application.entry.id,
              targetEntryId: allocation.targetEntryId,
              amount: this.toDecimal(allocation.amount),
              note: allocation.note || note || undefined,
              createdById: userId,
              createdByName: actor.name,
            },
          }),
        ),
      );

      await tx.partyLedgerAuditEvent.update({
        where: { id: audit.id },
        data: {
          afterState: {
            releaseEntryId: release.entry.id,
            applicationEntryId: application.entry.id,
            currentBalance: this.serializeDecimal(application.account.currentBalance),
            remainingUnallocatedAdvance: this.roundMoney(
              availableAdvance - allocationAmount,
            ).toFixed(2),
          } as Prisma.InputJsonValue,
          metadata: {
            sourceAdvanceEntryId: sourceAdvance.id,
            releaseEntryId: release.entry.id,
            applicationEntryId: application.entry.id,
            amount: allocationAmount.toFixed(2),
            canonicalSupplierId: identity.sourceEntityId,
            allocations: allocations.map((row, index) => ({
              allocationId: allocationRecords[index]?.id,
              targetEntryId: row.targetEntryId,
              targetReference: row.targetReference,
              amount: row.amount.toFixed(2),
            })),
            source: 'AP_SUPPLIER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      return {
        auditEventId: audit.id,
        account: this.serializeAccount(application.account),
        sourceAdvanceEntryId: sourceAdvance.id,
        releaseEntryId: release.entry.id,
        applicationEntryId: application.entry.id,
        allocatedAmount: allocationAmount.toFixed(2),
        remainingUnallocatedAdvance: this.roundMoney(
          availableAdvance - allocationAmount,
        ).toFixed(2),
        allocations: allocations.map((row, index) => ({
          id: allocationRecords[index]?.id,
          targetEntryId: row.targetEntryId,
          targetReference: row.targetReference,
          amount: row.amount.toFixed(2),
        })),
      };
    });

    const finance = await this.financeBridge.captureSupplierAdvanceApplication(
      businessId,
      committed.auditEventId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason: note || 'Supplier advance allocated to payable',
      },
    );

    return { ...committed, finance };
  }

  async reverseSupplierAdvanceAllocation(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: ReverseSupplierAdvanceAllocationDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.entry.void',
    );
    const originalAuditEventId = this.clean(body.allocationAuditEventId);
    const reason = this.clean(body.reason);

    if (!originalAuditEventId) {
      throw new BadRequestException(
        'Supplier advance allocation audit event is required',
      );
    }
    if (reason.length < 5) {
      throw new BadRequestException(
        'Supplier advance allocation reversal reason must be at least 5 characters',
      );
    }

    const actor = await this.getUserIdentity(userId);

    const committed = await this.prisma.$transaction(async (tx) => {
      const original = await tx.partyLedgerAuditEvent.findFirst({
        where: {
          id: originalAuditEventId,
          businessId,
          outletId,
          action: 'SUPPLIER_ADVANCE_ALLOCATED',
        },
      });

      if (!original?.ledgerAccountId) {
        throw new NotFoundException(
          'Supplier advance allocation audit event was not found',
        );
      }

      await this.acquireTransactionAdvisoryLock(
        tx,
        `supplier-advance:${businessId}:${original.ledgerAccountId}`,
      );

      const priorReversals = await tx.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          ledgerAccountId: original.ledgerAccountId,
          action: 'SUPPLIER_ADVANCE_ALLOCATION_REVERSED',
        },
        select: { id: true, metadata: true },
      });

      const alreadyReversed = priorReversals.some((row) => {
        const metadata = row.metadata as Record<string, unknown> | null;
        return String(metadata?.originalAuditEventId ?? '') === original.id;
      });

      if (alreadyReversed) {
        throw new BadRequestException(
          'Supplier advance allocation is already reversed',
        );
      }

      const metadata = (original.metadata ?? {}) as Record<string, unknown>;
      const releaseEntryId = this.clean(metadata.releaseEntryId);
      const applicationEntryId = this.clean(metadata.applicationEntryId);
      const amount = this.parseMoney(
        metadata.amount,
        'Original supplier advance allocation amount',
        { allowZero: false },
      );

      if (!releaseEntryId || !applicationEntryId) {
        throw new BadRequestException(
          'Original supplier advance allocation evidence is incomplete',
        );
      }

      const entries = await tx.ledgerEntry.findMany({
        where: {
          businessId,
          outletId,
          accountId: original.ledgerAccountId,
          id: { in: [releaseEntryId, applicationEntryId] },
        },
      });

      if (entries.length !== 2) {
        throw new BadRequestException(
          'Supplier advance allocation ledger entries are incomplete',
        );
      }
      if (entries.some((entry) => entry.isVoided)) {
        throw new BadRequestException(
          'Supplier advance allocation ledger entries are already voided',
        );
      }

      const voidedAt = new Date();

      await tx.ledgerEntry.updateMany({
        where: { id: { in: [releaseEntryId, applicationEntryId] } },
        data: {
          isVoided: true,
          voidReason: reason,
          voidedAt,
          voidedById: userId,
          voidedByName: actor.name,
        },
      });

      const reversalAudit = await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: original.ledgerAccountId,
          action: 'SUPPLIER_ADVANCE_ALLOCATION_REVERSED',
          actorUserId: userId,
          actorName: actor.name,
          reason,
          beforeState: {
            originalAuditEventId: original.id,
            releaseEntryId,
            applicationEntryId,
          } as Prisma.InputJsonValue,
          afterState: {
            releaseEntryVoided: true,
            applicationEntryVoided: true,
          } as Prisma.InputJsonValue,
          metadata: {
            originalAuditEventId: original.id,
            sourceAdvanceEntryId: metadata.sourceAdvanceEntryId ?? null,
            releaseEntryId,
            applicationEntryId,
            amount: amount.toFixed(2),
            canonicalSupplierId: metadata.canonicalSupplierId ?? null,
            source: 'AP_SUPPLIER_ADVANCE',
          } as Prisma.InputJsonValue,
        },
      });

      return {
        auditEventId: reversalAudit.id,
        originalAuditEventId: original.id,
        accountId: original.ledgerAccountId,
        amount: amount.toFixed(2),
        releaseEntryId,
        applicationEntryId,
      };
    });

    const finance = await this.financeBridge.captureSupplierAdvanceApplication(
      businessId,
      committed.auditEventId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason,
      },
    );

    return { ...committed, finance };
  }

  async getSupplierAdvances(businessId: string, accountId: string, outletId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: {
        id: accountId,
        businessId,
      },
      select: {
        id: true,
        type: true,
        status: true,
      },
    });

    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.type !== LedgerAccountType.Supplier) {
      throw new BadRequestException(
        'Supplier advances are available only for Supplier ledger accounts',
      );
    }

    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        businessId,
        outletId,
        accountId,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.ManualAdjustment,
        description: 'Supplier advance paid',
      },
      include: {
        allocationsAsSource: {
          where: { outletId },
          include: {
            targetEntry: {
              select: {
                id: true,
                isVoided: true,
                sourceReference: true,
                description: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const paymentReceiptIds = Array.from(
      new Set(
        entries
          .map((entry) => entry.paymentReceiptId)
          .filter(
            (paymentReceiptId): paymentReceiptId is string =>
              typeof paymentReceiptId === 'string' &&
              paymentReceiptId.length > 0,
          ),
      ),
    );

    const paymentReceipts =
      paymentReceiptIds.length > 0
        ? await this.prisma.paymentReceipt.findMany({
            where: {
              businessId,
              outletId,
              id: { in: paymentReceiptIds },
            },
            select: {
              id: true,
              receiptNumber: true,
              method: true,
              referenceNumber: true,
              receivedAt: true,
              status: true,
            },
          })
        : [];

    const paymentReceiptById = new Map(
      paymentReceipts.map((paymentReceipt) => [
        paymentReceipt.id,
        paymentReceipt,
      ]),
    );

    return {
      accountId,
      advances: entries.map((entry) => {
        const allocated = entry.allocationsAsSource.reduce(
          (sum, allocation) =>
            allocation.targetEntry?.isVoided
              ? sum
              : sum + this.toNumber(allocation.amount),
          0,
        );
        const original = this.toNumber(entry.creditAmount);
        const unallocated = entry.isVoided
          ? 0
          : this.roundMoney(Math.max(0, original - allocated));
        const paymentReceipt = entry.paymentReceiptId
          ? paymentReceiptById.get(entry.paymentReceiptId)
          : undefined;

        return {
          id: entry.id,
          sourceReference: entry.sourceReference,
          amount: original.toFixed(2),
          allocatedAmount: this.roundMoney(allocated).toFixed(2),
          unallocatedAmount: unallocated.toFixed(2),
          status: entry.isVoided
            ? 'VOIDED'
            : unallocated <= 0.005
              ? 'FULLY_ALLOCATED'
              : allocated > 0.005
                ? 'PARTIALLY_ALLOCATED'
                : 'UNALLOCATED',
          createdAt: entry.createdAt,
          createdByName: entry.createdByName,
          note: entry.note,
          payment: paymentReceipt
            ? {
                id: paymentReceipt.id,
                voucherNumber: paymentReceipt.receiptNumber,
                method: paymentReceipt.method,
                referenceNumber: paymentReceipt.referenceNumber,
                paidAt: paymentReceipt.receivedAt,
                status: paymentReceipt.status,
              }
            : null,
        };
      }),
    };
  }

  async supplierPayment(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    body: SupplierPaymentDto,
  ) {
    const outletId = await this.requireOperationalOutlet(
      businessId,
      userId,
      userRole,
      requestedOutletId,
      'ledger.supplierPayment.create',
    );
    const accountId = this.clean(body.accountId);
    const amount = this.parseMoney(body.amount, 'Supplier payment amount', {
      allowZero: false,
    });
    const method = this.normalizePaymentMethod(body.method);
    const note = this.clean(body.note);
    const requestedAllocations = this.parseAllocationRequests(body.allocations);
    const actor = await this.getUserIdentity(userId);

    if (!accountId) {
      throw new BadRequestException('Supplier ledger account is required');
    }

    const committed = await this.prisma.$transaction(async (tx) => {
      await this.acquireTransactionAdvisoryLock(tx, `ledger-settlement:${businessId}:${accountId}`);
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Ledger account not found');
      }
      if (account.type !== LedgerAccountType.Supplier) {
        throw new BadRequestException('Supplier payment requires supplier account');
      }
      if (account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Archived ledger account cannot be used');
      }
      const outletBalance = await this.getOutletAccountBalanceTx(
        tx,
        businessId,
        outletId,
        account.id,
      );
      if (amount > outletBalance + 0.005) {
        throw new BadRequestException(
          'Supplier payment is greater than the supplier ledger balance',
        );
      }

      const identity = await tx.partyLedgerIdentityLink.findFirst({
        where: {
          businessId,
          ledgerAccountId: account.id,
          identityType: PartyLedgerIdentityType.SUPPLIER,
        },
        select: { sourceEntityId: true },
      });
      if (!identity?.sourceEntityId) {
        throw new BadRequestException(
          'Supplier account is not linked to the canonical Procurement supplier.',
        );
      }

      const approvedBills = await tx.procurementSupplierBill.findMany({
        where: {
          businessId,
          outletId,
          supplierId: identity.sourceEntityId,
          status: ProcurementSupplierBillStatus.APPROVED,
        },
        select: {
          id: true,
          financeHandoff: {
            select: { status: true },
          },
        },
      });
      const financeReadyBillIds = approvedBills
        .filter((bill) => String(bill.financeHandoff?.status ?? '') === 'POSTED')
        .map((bill) => bill.id);
      if (financeReadyBillIds.length === 0) {
        throw new BadRequestException(
          'No Finance-posted approved supplier obligations are available for settlement.',
        );
      }

      const openTargets = await this.getOpenDebitAllocationTargets(
        tx,
        businessId,
        account.id,
        {
          outletId,
          kinds: [LedgerEntryKind.SupplierPurchase],
          sourceType: LedgerSourceType.SupplierBill,
          sourceIds: financeReadyBillIds,
        },
      );
      const payableTotal = this.roundMoney(
        openTargets.reduce((sum, target) => sum + target.remainingAmount, 0),
      );
      if (amount > payableTotal + 0.005) {
        throw new BadRequestException(
          'Supplier payment is greater than the Finance-posted approved payable balance.',
        );
      }
      const allocations = this.resolveLedgerPaymentAllocations(
        amount,
        openTargets,
        requestedAllocations,
      );

      const tenderEvidence = await this.resolveSupplierOutboundEvidence(
        tx,
        businessId,
        method,
        body,
      );

      const cashSession =
        method === PaymentMethod.Cash
          ? await tx.cashSession.findFirst({
              where: {
                businessId,
                outletId,
                status: CashSessionStatus.Open,
              },
              orderBy: { openedAt: 'desc' },
            })
          : null;
      if (method === PaymentMethod.Cash && !cashSession) {
        throw new BadRequestException(
          'Open a cash drawer before cash supplier payment',
        );
      }

      const voucherCount = await tx.paymentReceipt.count({
        where: { businessId, source: PaymentSource.SupplierPayment },
      });
      const voucherNumber =
        'SPV-' +
        new Date().toISOString().slice(0, 10).replace(/-/g, '') +
        '-' +
        String(voucherCount + 1).padStart(5, '0');
      // Outgoing supplier Bank Transfer/Cheque payments are direct Finance
      // source-bank disbursements. They are not merchant receivable clearing batches.
      const settlementStatus = PaymentSettlementStatus.NotRequired;
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          outletId,
          businessDayId: cashSession?.businessDayId ?? undefined,
          accountId: account.id,
          accountName: account.name,
          receiptNumber: voucherNumber,
          source: PaymentSource.SupplierPayment,
          sourceReference: voucherNumber,
          method,
          amount: this.toDecimal(amount),
          receivedAmount: this.toDecimal(amount),
          changeReturn: this.toDecimal(0),
          referenceNumber: tenderEvidence.referenceNumber || undefined,
          bankName: tenderEvidence.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus,
          receivedById: userId,
          receivedByName: actor.name,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: note || undefined,
          parts: {
            create: {
              method,
              channel: tenderEvidence.channel,
              amount: this.toDecimal(amount),
              referenceNumber: tenderEvidence.referenceNumber || undefined,
              bankName: tenderEvidence.bankName || undefined,
              bankAccountId: tenderEvidence.bankAccountId || undefined,
              chequeDate: tenderEvidence.chequeDate || undefined,
              chequeBranchName: tenderEvidence.chequeBranchName || undefined,
              settlementStatus,
            },
          },
        },
        include: { parts: true },
      });

      const result = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.SupplierPayment,
        sourceType: LedgerSourceType.PaymentReceipt,
        sourceId: payment.id,
        sourceReference: voucherNumber,
        paymentReceiptId: payment.id,
        paymentMethod: method,
        handledByName: actor.name,
        amount,
        description: 'Supplier payment ' + voucherNumber,
        note: note || undefined,
        createdById: userId,
        createdByName: actor.name,
      });

      const allocationRecords = await Promise.all(
        allocations.map((allocation) =>
          tx.ledgerEntryAllocation.create({
            data: {
              businessId,
              outletId,
              accountId: account.id,
              sourceEntryId: result.entry.id,
              targetEntryId: allocation.targetEntryId,
              amount: this.toDecimal(allocation.amount),
              note: allocation.note || `Supplier payment ${voucherNumber}`,
              createdById: userId,
              createdByName: actor.name,
            },
          }),
        ),
      );

      if (cashSession) {
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: cashSession.id,
            direction: CashMovementDirection.CashOut,
            source: PaymentSource.SupplierPayment,
            sourceReference: voucherNumber,
            amount: this.toDecimal(amount),
            note: note || `Supplier payment ${voucherNumber}`,
            userId,
            userName: actor.name,
          },
        });
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }

      await tx.partyLedgerAuditEvent.create({
        data: {
          businessId,
          outletId,
          ledgerAccountId: account.id,
          action: 'SUPPLIER_PAYMENT_POSTED',
          actorUserId: userId,
          actorName: actor.name,
          reason: note || 'Supplier payable settlement',
          afterState: {
            voucherNumber,
            paymentReceiptId: payment.id,
            ledgerEntryId: result.entry.id,
            amount: amount.toFixed(2),
            paymentMethod: method,
            balanceAfter: this.toNumber(result.account.currentBalance).toFixed(2),
            allocationCount: allocationRecords.length,
          } as Prisma.InputJsonValue,
          metadata: {
            sourceAuthority: 'LEDGER_PAYABLES',
            canonicalSupplierId: identity.sourceEntityId,
            paymentMethod: method,
            referenceNumber: tenderEvidence.referenceNumber || null,
            sourceBankAccountId: tenderEvidence.bankAccountId,
            sourceBankName: tenderEvidence.bankName,
            sourceBankLabel: tenderEvidence.sourceBankLabel,
            chequeDate: tenderEvidence.chequeDate?.toISOString() ?? null,
            automaticAllocation: requestedAllocations.length === 0,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        paymentReceiptId: payment.id,
        voucherNumber,
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
        payment: this.serializePayment(payment),
        allocations: allocationRecords.map((allocation, index) => ({
          id: allocation.id,
          targetEntryId: allocation.targetEntryId,
          targetReference: allocations[index]?.targetReference,
          appliedAmount: this.serializeDecimal(allocation.amount),
          amount: this.serializeDecimal(allocation.amount),
        })),
        settlement: {
          paidAmount: amount.toFixed(2),
          balanceAfter: this.toNumber(result.account.currentBalance).toFixed(2),
          allocationMode: requestedAllocations.length > 0 ? 'MANUAL' : 'AUTO',
        },
      };
    });

    const finance = await this.financeBridge.capturePaymentReceipt(
      businessId,
      committed.paymentReceiptId,
      {
        actorUserId: userId,
        actorName: actor.name,
        reason: 'Ledger supplier payable settlement committed',
      },
    );
    const { paymentReceiptId: _paymentReceiptId, ...result } = committed;
    return { ...result, finance };
  }

  async voidEntry(
    businessId: string,
    userId: string,
    userRole: string,
    requestedOutletId: string,
    entryId: string,
    body: VoidLedgerEntryDto,
    options?: { trustedIntegration?: 'PAYROLL' },
  ) {
    const outletId =
      options?.trustedIntegration === 'PAYROLL'
        ? await this.requireTrustedIntegrationOutlet(
            businessId,
            requestedOutletId,
          )
        : await this.requireOperationalOutlet(
            businessId,
            userId,
            userRole,
            requestedOutletId,
            'ledger.entry.void',
          );
    const reason = this.clean(body.reason);
    if (reason.length < 3) {
      throw new BadRequestException('Void reason is required');
    }
    const userName = await this.getUserName(userId);
    const committed = await this.prisma.$transaction(async (tx) => {
      const entry = await tx.ledgerEntry.findFirst({
        where: {
          id: entryId,
          businessId,
          outletId,
        },
        include: {
          account: true,
          allocationsAsSource: {
            include: {
              targetEntry: {
                select: {
                  id: true,
                  kind: true,
                  isVoided: true,
                  sourceReference: true,
                  description: true,
                },
              },
            },
          },
          allocationsAsTarget: {
            include: {
              sourceEntry: {
                select: {
                  id: true,
                  kind: true,
                  isVoided: true,
                  sourceReference: true,
                  description: true,
                },
              },
            },
          },
        },
      });      if (!entry) {
        throw new NotFoundException('Ledger entry not found');
      }
      if (entry.isVoided) {
        throw new BadRequestException('Ledger entry is already voided');
      }
      if (entry.kind === LedgerEntryKind.OpeningBalance) {
        throw new BadRequestException(
          'Opening balance cannot be voided. Use manual adjustment for correction.',
        );
      }
      if (entry.kind === LedgerEntryKind.Void) {
        throw new BadRequestException('Void reversal entry cannot be voided');
      }
      if (entry.account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Restore account before voiding entries');
      }
      const activeSourceAllocations = Array.isArray(entry.allocationsAsSource)
        ? entry.allocationsAsSource.filter(
            (allocation: any) => !allocation.targetEntry?.isVoided,
          )
        : [];
      const activeTargetAllocations = Array.isArray(entry.allocationsAsTarget)
        ? entry.allocationsAsTarget.filter(
            (allocation: any) => !allocation.sourceEntry?.isVoided,
          )
        : [];
      if (
        entry.kind === LedgerEntryKind.CreditSale &&
        activeTargetAllocations.length > 0
      ) {
        throw new BadRequestException(
          'This credit sale has active bill-wise collections. Void the collection entry first, then void the credit sale if still required.',
        );
      }
      if (
        entry.kind === LedgerEntryKind.ManualAdjustment &&
        entry.description === 'Accounts receivable write-off'
      ) {
        throw new BadRequestException(
          'Receivable write-offs must be reversed from the governed Write-off workflow so Finance receives the matching reversal event.',
        );
      }
      if (
        entry.kind === LedgerEntryKind.ManualAdjustment &&
        entry.description === 'Customer advance received' &&
        activeSourceAllocations.length > 0
      ) {
        throw new BadRequestException(
          'This customer advance has active receivable allocations. Reverse those advance allocations first, then void the advance if required.',
        );
      }
      if (
        entry.kind === LedgerEntryKind.ManualAdjustment &&
        entry.description === 'Supplier advance paid' &&
        activeSourceAllocations.length > 0
      ) {
        throw new BadRequestException(
          'This supplier advance has active payable allocations. Reverse those advance allocations first, then void the advance if required.',
        );
      }
      const amount =
        entry.direction === LedgerEntryDirection.Debit
          ? this.toNumber(entry.debitAmount)
          : this.toNumber(entry.creditAmount);
      if (amount <= 0) {
        throw new BadRequestException('Ledger entry amount is invalid');
      }
      const reverseDirection =
        entry.direction === LedgerEntryDirection.Debit
          ? LedgerEntryDirection.Credit
          : LedgerEntryDirection.Debit;
      let paymentToVoid: any = null;
      let linkedDiscountEntry: any = null;
      let cashSessionToRecalculate: string | null = null;
      if (entry.paymentReceiptId) {
        paymentToVoid = await tx.paymentReceipt.findFirst({
          where: {
            id: entry.paymentReceiptId,
            businessId,
            outletId,
          },
          include: {
            parts: true,
          },
        });
        if (!paymentToVoid) {
          throw new BadRequestException(
            'Linked payment receipt was not found. Entry cannot be voided safely.',
          );
        }
        const durableRefundActivity = await tx.paymentRefund.findFirst({
          where: { paymentReceiptId: paymentToVoid.id, state: { in: ['REQUESTED', 'NEEDS_RECONCILIATION', 'CONFIRMED'] } },
          select: { id: true },
        });
        if (durableRefundActivity) {
          throw new BadRequestException('Linked payment has durable refund activity. Reconcile before reversal.');
        }
        if (
          paymentToVoid.status === PaymentStatus.Voided ||
          paymentToVoid.status === PaymentStatus.Refunded
        ) {
          throw new BadRequestException('Linked payment is already voided/refunded');
        }
        if (paymentToVoid.settlementStatus === PaymentSettlementStatus.Settled) {
          throw new BadRequestException(
            'Settled historical Legacy QR / Card payment cannot be voided from ledger. Use refund/reversal workflow.',
          );
        }
        const hasCashPart = paymentToVoid.parts.some(
          (part: any) => part.method === PaymentMethod.Cash,
        );
        if (hasCashPart && paymentToVoid.cashSessionId) {
          const session = await tx.cashSession.findFirst({
            where: {
              id: paymentToVoid.cashSessionId,
              businessId,
              outletId,
            },
          });
          if (!session) {
            throw new BadRequestException(
              'Linked cash session was not found. Entry cannot be voided safely.',
            );
          }
          if (session.status !== CashSessionStatus.Open) {
            throw new BadRequestException(
              'Cash-linked ledger entry cannot be voided after cash drawer is closed.',
            );
          }
          if (
            entry.kind === LedgerEntryKind.SupplierPayment ||
            (
              entry.kind === LedgerEntryKind.ManualAdjustment &&
              entry.description === 'Supplier advance paid'
            )
          ) {
            await tx.cashMovement.create({
              data: {
                businessId,
                cashSessionId: session.id,
                direction: CashMovementDirection.CashIn,
                source: PaymentSource.SupplierPayment,
                sourceReference: 'VOID-' + (entry.sourceReference || entry.id),
                amount: this.toDecimal(amount),
                note:
                  entry.description === 'Supplier advance paid'
                    ? 'Void supplier advance: ' + reason
                    : 'Void supplier payment: ' + reason,
                userId,
                userName,
              },
            });
          }
          cashSessionToRecalculate = session.id;
        }
      }
      if (
        entry.kind === LedgerEntryKind.DueCollection &&
        entry.paymentReceiptId
      ) {
        linkedDiscountEntry = await tx.ledgerEntry.findFirst({
          where: {
            businessId,
            outletId,
            accountId: entry.accountId,
            kind: LedgerEntryKind.ManualAdjustment,
            sourceType: LedgerSourceType.PaymentReceipt,
            sourceId: entry.paymentReceiptId,
            description: 'Collection settlement discount',
            isVoided: false,
          },
          include: {
            allocationsAsSource: {
              include: {
                targetEntry: {
                  select: {
                    id: true,
                    isVoided: true,
                    sourceReference: true,
                    description: true,
                  },
                },
              },
            },
          },
        });
      }

      if (
        !entry.paymentReceiptId &&
        entry.kind === LedgerEntryKind.SupplierPayment &&
        entry.paymentMethod === PaymentMethod.Cash
      ) {
        const movement = await tx.cashMovement.findFirst({
          where: {
            businessId,
            source: PaymentSource.SupplierPayment,
            sourceReference: entry.sourceReference,
            direction: CashMovementDirection.CashOut,
          },
          orderBy: { createdAt: 'desc' },
        });
        if (!movement?.cashSessionId) {
          throw new BadRequestException(
            'Cash supplier payment movement was not found. Entry cannot be voided safely.',
          );
        }
        const session = await tx.cashSession.findFirst({
          where: {
            id: movement.cashSessionId,
            businessId,
            outletId,
          },
        });
        if (!session) {
          throw new BadRequestException(
            'Linked cash session was not found. Entry cannot be voided safely.',
          );
        }
        if (session.status !== CashSessionStatus.Open) {
          throw new BadRequestException(
            'Cash supplier payment cannot be voided after cash drawer is closed.',
          );
        }
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: session.id,
            direction: CashMovementDirection.CashIn,
            source: PaymentSource.SupplierPayment,
            sourceReference: 'VOID-' + (entry.sourceReference || entry.id),
            amount: this.toDecimal(amount),
            note: 'Void supplier payment: ' + reason,
            userId,
            userName,
          },
        });
        cashSessionToRecalculate = session.id;
      }
      await tx.ledgerEntry.update({
        where: { id: entry.id },
        data: {
          isVoided: true,
          voidReason: reason,
          voidedAt: new Date(),
          voidedById: userId,
          voidedByName: userName,
        },
      });
      if (linkedDiscountEntry) {
        await tx.ledgerEntry.update({
          where: { id: linkedDiscountEntry.id },
          data: {
            isVoided: true,
            voidReason: reason,
            voidedAt: new Date(),
            voidedById: userId,
            voidedByName: userName,
          },
        });
      }
      if (paymentToVoid) {
        await tx.paymentReceipt.update({
          where: {
            id: paymentToVoid.id,
          },
          data: {
            status: PaymentStatus.Voided,
            voidReason: reason,
            voidedById: userId,
            voidedAt: new Date(),
          },
        });
      }
      const reversal = await this.createLedgerEntry(tx, {
        businessId,
        outletId,
        accountId: entry.accountId,
        direction: reverseDirection,
        kind: LedgerEntryKind.Void,
        sourceType: LedgerSourceType.Manual,
        sourceId: entry.id,
        sourceReference: 'VOID-' + (entry.sourceReference || entry.id),
        amount,
        paymentMethod: entry.paymentMethod || undefined,
        handledByName: userName,
        description: 'Void reversal for: ' + entry.description,
        note: reason,
        createdById: userId,
        createdByName: userName,
      });
      let discountReversal: { account: any; entry: any } | null = null;
      if (linkedDiscountEntry) {
        const discountAmount = this.toNumber(linkedDiscountEntry.creditAmount);
        if (discountAmount > 0) {
          discountReversal = await this.createLedgerEntry(tx, {
            businessId,
            outletId,
            accountId: entry.accountId,
            direction: LedgerEntryDirection.Debit,
            kind: LedgerEntryKind.Void,
            sourceType: LedgerSourceType.Manual,
            sourceId: linkedDiscountEntry.id,
            sourceReference: 'VOID-' + (linkedDiscountEntry.sourceReference || linkedDiscountEntry.id),
            amount: discountAmount,
            handledByName: userName,
            description: 'Void reversal for collection settlement discount',
            note: reason,
            createdById: userId,
            createdByName: userName,
          });
        }
      }
      if (entry.kind === LedgerEntryKind.DueCollection) {
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            outletId,
            ledgerAccountId: entry.accountId,
            action: 'RECEIVABLE_COLLECTION_VOIDED',
            actorUserId: userId,
            actorName: userName,
            reason,
            beforeState: {
              collectionEntryId: entry.id,
              paymentReceiptId: entry.paymentReceiptId ?? null,
            } as Prisma.InputJsonValue,
            afterState: {
              reversalEntryId: reversal.entry.id,
              discountReversalEntryId: discountReversal?.entry.id ?? null,
            } as Prisma.InputJsonValue,
            metadata: {
              source: 'LEDGER_COLLECTIONS',
              governedVoid: true,
            } as Prisma.InputJsonValue,
          },
        });
      }
      if (
        entry.kind === LedgerEntryKind.ManualAdjustment &&
        entry.description === 'Customer advance received'
      ) {
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            outletId,
            ledgerAccountId: entry.accountId,
            action: 'CUSTOMER_ADVANCE_VOIDED',
            actorUserId: userId,
            actorName: userName,
            reason,
            beforeState: {
              advanceEntryId: entry.id,
              paymentReceiptId: entry.paymentReceiptId ?? null,
              amount: this.serializeDecimal(entry.creditAmount),
            } as Prisma.InputJsonValue,
            afterState: {
              reversalEntryId: reversal.entry.id,
            } as Prisma.InputJsonValue,
            metadata: {
              source: 'AR_CUSTOMER_ADVANCE',
              governedVoid: true,
            } as Prisma.InputJsonValue,
          },
        });
      }
      if (
        entry.kind === LedgerEntryKind.ManualAdjustment &&
        entry.description === 'Supplier advance paid'
      ) {
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            outletId,
            ledgerAccountId: entry.accountId,
            action: 'SUPPLIER_ADVANCE_VOIDED',
            actorUserId: userId,
            actorName: userName,
            reason,
            beforeState: {
              advanceEntryId: entry.id,
              paymentReceiptId: entry.paymentReceiptId ?? null,
              amount: this.serializeDecimal(entry.creditAmount),
            } as Prisma.InputJsonValue,
            afterState: {
              reversalEntryId: reversal.entry.id,
            } as Prisma.InputJsonValue,
            metadata: {
              source: 'AP_SUPPLIER_ADVANCE',
              governedVoid: true,
            } as Prisma.InputJsonValue,
          },
        });
      }
      if (entry.kind === LedgerEntryKind.SupplierPayment) {
        await tx.partyLedgerAuditEvent.create({
          data: {
            businessId,
            outletId,
            ledgerAccountId: entry.accountId,
            action: 'SUPPLIER_PAYMENT_VOIDED',
            actorUserId: userId,
            actorName: userName,
            reason,
            beforeState: {
              supplierPaymentEntryId: entry.id,
              paymentReceiptId: entry.paymentReceiptId ?? null,
            } as Prisma.InputJsonValue,
            afterState: {
              reversalEntryId: reversal.entry.id,
            } as Prisma.InputJsonValue,
            metadata: {
              source: 'LEDGER_PAYABLES',
              governedVoid: true,
            } as Prisma.InputJsonValue,
          },
        });
      }
      if (cashSessionToRecalculate) {
        await this.updateCashSessionLiveTotals(
          tx,
          businessId,
          cashSessionToRecalculate,
        );
      }
      return {
        paymentReceiptId: entry.paymentReceiptId ?? null,
        message: 'Ledger entry voided with reversal entry. No entry was deleted.',
        allocationStatus:
          entry.kind === LedgerEntryKind.DueCollection || entry.kind === LedgerEntryKind.SupplierPayment
            ? 'Linked settlement allocations are preserved for audit but ignored because the payment entry is voided.'
            : activeTargetAllocations.length > 0
              ? 'Entry had allocation history. Active allocated collections must be voided before the credit sale can be voided.'
              : 'No active bill-wise allocation reversal was required.',
        voidedAllocations: [
          ...activeSourceAllocations.map((allocation: any) => ({
            id: allocation.id,
            source: 'PAYMENT',
            targetEntryId: allocation.targetEntryId,
            targetReference:
              allocation.targetEntry?.sourceReference ||
              allocation.targetEntry?.description ||
              allocation.targetEntryId,
            amount: this.serializeDecimal(allocation.amount),
          })),
          ...((linkedDiscountEntry?.allocationsAsSource ?? []) as any[]).map((allocation: any) => ({
            id: allocation.id,
            source: 'DISCOUNT',
            targetEntryId: allocation.targetEntryId,
            targetReference:
              allocation.targetEntry?.sourceReference ||
              allocation.targetEntry?.description ||
              allocation.targetEntryId,
            amount: this.serializeDecimal(allocation.amount),
          })),
        ],
        voidedEntryId: entry.id,
        reversalEntry: this.serializeEntry(reversal.entry),
        discountReversalEntry: discountReversal
          ? this.serializeEntry(discountReversal.entry)
          : null,
        account: this.serializeAccount(discountReversal?.account ?? reversal.account),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    let finance: unknown[] = [];
    if (committed.paymentReceiptId) {
      finance = await this.financeBridge.capturePaymentReceipt(
        businessId,
        committed.paymentReceiptId,
        { actorUserId: userId, actorName: userName, reason },
      );
    }
    const { paymentReceiptId: _paymentReceiptId, ...result } = committed;
    return { ...result, finance };
  }
  async getLogs(businessId: string, outletId: string, query: LedgerLogsQueryDto) {
    const takeRaw = Number(query.take ?? 200);
    const take = Number.isFinite(takeRaw)
      ? Math.min(Math.max(Math.floor(takeRaw), 1), 500)
      : 200;
    const where: Prisma.LedgerEntryWhereInput = {
      businessId,
      outletId,
    };
    if (query.accountId) {
      where.accountId = query.accountId;
    }
    if (query.kind && query.kind !== 'All') {
      where.kind = query.kind as LedgerEntryKind;
    }
    if (query.status === 'Active') {
      where.isVoided = false;
    }
    if (query.status === 'Voided') {
      where.isVoided = true;
    }
    if (query.type && query.type !== 'All') {
      where.account = {
        type: this.normalizeAccountType(query.type),
      };
    }
    const search = this.clean(query.search);
    if (search) {
      where.OR = [
        { description: { contains: search, mode: 'insensitive' } },
        { note: { contains: search, mode: 'insensitive' } },
        { sourceReference: { contains: search, mode: 'insensitive' } },
        { account: { name: { contains: search, mode: 'insensitive' } } },
        { account: { code: { contains: search, mode: 'insensitive' } } },
      ];
    }
    const entries = await this.prisma.ledgerEntry.findMany({
      where,
      include: {
        account: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            status: true,
            currentBalance: true,
            creditLimit: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take,
    });
    const outletBalances = await this.outletBalanceMap(
      businessId,
      outletId,
      entries.map((entry) => entry.accountId),
    );
    return {
      logs: entries.map((entry) => ({
        id: entry.id,
        createdAt: entry.createdAt,
        type: 'LedgerEntry',
        account: this.serializeAccount({
          ...entry.account,
          currentBalance:
            outletBalances.get(entry.accountId) ?? this.toDecimal(0),
        }),
        direction: entry.direction,
        kind: entry.kind,
        sourceType: entry.sourceType,
        sourceReference: entry.sourceReference,
        debitAmount: this.serializeDecimal(entry.debitAmount),
        creditAmount: this.serializeDecimal(entry.creditAmount),
        balanceAfter: this.serializeDecimal(entry.balanceAfter),
        paymentMethod: entry.paymentMethod,
        handledByName: entry.handledByName || entry.createdByName,
        description: entry.description,
        note: entry.note,
        isVoided: entry.isVoided,
        voidReason: entry.voidReason,
        voidedAt: entry.voidedAt,
        voidedByName: entry.voidedByName,
      })),
    };
  }
}






import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceBankAccountStatus,
  ModuleSettingSource,
  OutletStatus,
  PaymentChannel,
  PaymentMethod,
  PlatformModuleKey,
  Prisma,
  TerminalStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";

const PAYMENT_CONFIGURATION_KEY = "paymentConfiguration";
const PAYMENT_CONFIGURATION_VERSION = 2;

const CONFIGURABLE_METHODS = [
  PaymentMethod.Cash,
  PaymentMethod.DigitalPayment,
  PaymentMethod.Card,
  PaymentMethod.BankTransfer,
  PaymentMethod.Cheque,
] as const;

const DEFAULT_METHOD_ORDER: PaymentMethod[] = [
  PaymentMethod.Cash,
  PaymentMethod.DigitalPayment,
  PaymentMethod.Card,
  PaymentMethod.BankTransfer,
  PaymentMethod.Cheque,
];

const DEFAULT_ENABLED_METHODS = new Set<PaymentMethod>([
  PaymentMethod.Cash,
]);

export type OutletDigitalPaymentProvider = {
  id: string;
  provider: string;
  channel: PaymentChannel;
  merchantReference: string | null;
  enabled: boolean;
};

export type OutletCardTerminalProfile = {
  id: string;
  label: string;
  acquirer: string;
  merchantReference: string | null;
  terminalReference: string | null;
  enabled: boolean;
};

export type OutletPaymentConfiguration = {
  version: 2;
  enabledMethods: PaymentMethod[];
  methodOrder: PaymentMethod[];
  cardTerminalProfiles: OutletCardTerminalProfile[];
  digitalProviders: OutletDigitalPaymentProvider[];
  bankTransferBankAccountIds: string[];
};

type AuthenticatedActor = {
  userId?: string;
  id?: string;
  email?: string;
  businessId?: string;
  role?: string;
};

type SettlementPartLike = {
  method?: unknown;
  channel?: unknown;
  provider?: unknown;
  acceptanceProfileId?: unknown;
  merchantReference?: unknown;
  terminalReference?: unknown;
  bankName?: unknown;
  bankAccountId?: unknown;
  chequeDate?: unknown;
  chequeBranchName?: unknown;
};

@Injectable()
export class OutletPaymentConfigurationService {
  constructor(private readonly prisma: PrismaService) {}

  private cleanText(value: unknown, max = 160) {
    const text = String(value ?? "").trim().replace(/\s+/g, " ");
    return text ? text.slice(0, max) : "";
  }

  private paymentMethodLabel(method: PaymentMethod) {
    if (method === PaymentMethod.DigitalPayment) return "E-Wallet";
    if (method === PaymentMethod.BankTransfer) return "Bank Transfer";
    if (method === PaymentMethod.QR) return "Legacy QR";
    return String(method);
  }

  private requireBusinessId(actor: AuthenticatedActor | undefined) {
    const businessId = this.cleanText(actor?.businessId, 100);
    if (!businessId) {
      throw new BadRequestException("Authenticated business context is required.");
    }
    return businessId;
  }

  private asObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
    if (!value || Array.isArray(value) || typeof value !== "object") {
      return {};
    }
    return value as Record<string, unknown>;
  }

  private isConfigurableMethod(value: unknown): value is PaymentMethod {
    return (CONFIGURABLE_METHODS as readonly PaymentMethod[]).includes(
      value as PaymentMethod,
    );
  }

  private normalizeMethodList(
    value: unknown,
    fallback: PaymentMethod[],
  ): PaymentMethod[] {
    if (!Array.isArray(value)) return [...fallback];

    const seen = new Set<PaymentMethod>();
    const result: PaymentMethod[] = [];

    for (const item of value) {
      const method = String(item ?? "") as PaymentMethod;
      if (!this.isConfigurableMethod(method) || seen.has(method)) continue;
      seen.add(method);
      result.push(method);
    }

    return result;
  }

  private normalizeMethodOrder(value: unknown): PaymentMethod[] {
    const requested = this.normalizeMethodList(value, []);
    const seen = new Set(requested);
    for (const method of DEFAULT_METHOD_ORDER) {
      if (!seen.has(method)) {
        requested.push(method);
        seen.add(method);
      }
    }
    return requested;
  }

  private normalizeCardTerminalProfiles(value: unknown): OutletCardTerminalProfile[] {
    if (!Array.isArray(value)) return [];

    const profiles: OutletCardTerminalProfile[] = [];
    const seen = new Set<string>();

    for (const item of value.slice(0, 20)) {
      if (!item || Array.isArray(item) || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const label = this.cleanText(row.label, 80);
      const acquirer = this.cleanText(row.acquirer, 80);
      if (!label || !acquirer) continue;

      const duplicateKey = `${label.toLowerCase()}::${acquirer.toLowerCase()}`;
      if (seen.has(duplicateKey)) continue;
      seen.add(duplicateKey);

      profiles.push({
        id: this.cleanText(row.id, 100) || randomUUID(),
        label,
        acquirer,
        merchantReference: this.cleanText(row.merchantReference, 120) || null,
        terminalReference: this.cleanText(row.terminalReference, 120) || null,
        enabled: row.enabled !== false,
      });
    }

    return profiles;
  }

  private normalizeDigitalProviders(value: unknown): OutletDigitalPaymentProvider[] {
    if (!Array.isArray(value)) return [];

    const providers: OutletDigitalPaymentProvider[] = [];
    const seen = new Set<string>();

    for (const item of value.slice(0, 30)) {
      if (!item || Array.isArray(item) || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const provider = this.cleanText(row.provider, 80);
      if (!provider) continue;

      const channel = PaymentChannel.Wallet;

      const duplicateKey = provider.toLowerCase();
      if (seen.has(duplicateKey)) continue;
      seen.add(duplicateKey);

      providers.push({
        id: this.cleanText(row.id, 100) || randomUUID(),
        provider,
        channel,
        merchantReference: this.cleanText(row.merchantReference, 120) || null,
        enabled: row.enabled !== false,
      });
    }

    return providers;
  }

  private normalizeConfiguration(value: unknown): OutletPaymentConfiguration {
    const raw =
      value && !Array.isArray(value) && typeof value === "object"
        ? (value as Record<string, unknown>)
        : {};

    const enabledMethods = this.normalizeMethodList(
      raw.enabledMethods,
      [...DEFAULT_ENABLED_METHODS],
    );
    const methodOrder = this.normalizeMethodOrder(raw.methodOrder);
    const cardTerminalProfiles = this.normalizeCardTerminalProfiles(
      raw.cardTerminalProfiles,
    );
    const digitalProviders = this.normalizeDigitalProviders(raw.digitalProviders);
    const bankTransferBankAccountIds = Array.isArray(
      raw.bankTransferBankAccountIds,
    )
      ? [
          ...new Set(
            raw.bankTransferBankAccountIds
              .map((value) => this.cleanText(value, 100))
              .filter(Boolean),
          ),
        ].slice(0, 30)
      : [];

    return {
      version: PAYMENT_CONFIGURATION_VERSION,
      enabledMethods,
      methodOrder,
      cardTerminalProfiles,
      digitalProviders,
      bankTransferBankAccountIds,
    };
  }

  private defaultConfiguration(): OutletPaymentConfiguration {
    return this.normalizeConfiguration({
      enabledMethods: [...DEFAULT_ENABLED_METHODS],
      methodOrder: DEFAULT_METHOD_ORDER,
      cardTerminalProfiles: [],
      digitalProviders: [],
      bankTransferBankAccountIds: [],
    });
  }

  private async requireOutlet(businessId: string, outletId: string) {
    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
        status: { not: OutletStatus.ARCHIVED },
      },
      select: {
        id: true,
        businessId: true,
        name: true,
        code: true,
        status: true,
        isDefault: true,
      },
    });

    if (!outlet) {
      throw new NotFoundException("Outlet not found.");
    }
    return outlet;
  }

  private async resolveSettlementOutlet(
    businessId: string,
    requestedOutletId?: unknown,
    requestedTerminalId?: unknown,
  ) {
    const outletId = this.cleanText(requestedOutletId, 100);
    const terminalId = this.cleanText(requestedTerminalId, 100);

    const terminal = terminalId
      ? await this.prisma.terminal.findFirst({
          where: {
            id: terminalId,
            businessId,
            status: TerminalStatus.ACTIVE,
          },
          select: {
            id: true,
            outletId: true,
          },
        })
      : null;

    if (terminalId && !terminal) {
      throw new BadRequestException({
        code: "PAYMENT_CONFIGURATION_TERMINAL_NOT_FOUND",
        message: "The selected terminal is unavailable for payment acceptance.",
      });
    }

    if (outletId && terminal && terminal.outletId !== outletId) {
      throw new BadRequestException({
        code: "PAYMENT_CONFIGURATION_TERMINAL_OUTLET_MISMATCH",
        message: "The selected terminal does not belong to the selected outlet.",
      });
    }

    const resolvedOutletId = outletId || terminal?.outletId || "";
    if (resolvedOutletId) {
      return this.requireOutlet(businessId, resolvedOutletId);
    }

    const outlet =
      (await this.prisma.outlet.findFirst({
        where: {
          businessId,
          status: OutletStatus.ACTIVE,
          isDefault: true,
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          businessId: true,
          name: true,
          code: true,
          status: true,
          isDefault: true,
        },
      })) ||
      (await this.prisma.outlet.findFirst({
        where: {
          businessId,
          status: OutletStatus.ACTIVE,
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          businessId: true,
          name: true,
          code: true,
          status: true,
          isDefault: true,
        },
      }));

    if (!outlet) {
      throw new NotFoundException("No active outlet is available for payment acceptance.");
    }

    return outlet;
  }

  private async loadSetting(businessId: string, outletId: string) {
    return this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId,
          moduleKey: PlatformModuleKey.PAYMENTS,
        },
      },
    });
  }

  private configurationFromSetting(
    setting: Awaited<ReturnType<OutletPaymentConfigurationService["loadSetting"]>>,
  ) {
    if (!setting) return this.defaultConfiguration();
    const configRoot = this.asObject(setting.config);
    return this.normalizeConfiguration(configRoot[PAYMENT_CONFIGURATION_KEY]);
  }

  private async canonicalBankAccounts(businessId: string) {
    const bankRole = await this.prisma.financeAccountRoleMap.findFirst({
      where: {
        businessId,
        roleKey: "BANK",
        isActive: true,
      },
      select: {
        accountId: true,
      },
    });

    if (!bankRole) return [];

    return this.prisma.financeBankAccount.findMany({
      where: {
        businessId,
        status: FinanceBankAccountStatus.ACTIVE,
        financeControlAccountId: bankRole.accountId,
      },
      select: {
        id: true,
        code: true,
        bankName: true,
        accountName: true,
        accountNumber: true,
        branchName: true,
        isPrimary: true,
      },
      orderBy: [{ isPrimary: "desc" }, { bankName: "asc" }, { accountName: "asc" }],
    });
  }

  private maskAccountNumber(value: string | null) {
    const text = this.cleanText(value, 80);
    if (!text) return null;
    if (text.length <= 4) return `••••${text}`;
    return `•••• ${text.slice(-4)}`;
  }

  private async buildResponse(businessId: string, outletId: string) {
    const [outlet, setting, banks] = await Promise.all([
      this.requireOutlet(businessId, outletId),
      this.loadSetting(businessId, outletId),
      this.canonicalBankAccounts(businessId),
    ]);
    const configuration = this.configurationFromSetting(setting);

    return {
      outlet,
      configuration,
      bankAccounts: banks.map((bank) => ({
        id: bank.id,
        code: bank.code,
        bankName: bank.bankName,
        accountName: bank.accountName,
        maskedAccountNumber: this.maskAccountNumber(bank.accountNumber),
        branchName: bank.branchName,
        isPrimary: bank.isPrimary,
      })),
      requirements: {
        card: {
          referenceRequired: true,
          configuredTerminalProfileRequired: true,
          fullPanForbidden: true,
          cvvForbidden: true,
        },
        digitalPayment: {
          referenceRequired: true,
          configuredProviderRequired: true,
          allowedChannels: [PaymentChannel.Wallet],
        },
        bankTransfer: {
          referenceRequired: true,
          canonicalBankAccountRequired: true,
          allowedChannels: [
            PaymentChannel.ManualBankTransfer,
            PaymentChannel.MobileBanking,
            PaymentChannel.InternetBanking,
            PaymentChannel.ConnectIPS,
          ],
        },
        cheque: {
          chequeNumberRequired: true,
          bankNameRequired: true,
          branchNameRequired: true,
          chequeDateRequired: true,
          pendingClearance: true,
        },
        credit: {
          separatelyGoverned: true,
          authority: "CUSTOMER_CRM",
        },
      },
      authority: {
        storage: "OutletModuleSetting.config.PAYMENTS.paymentConfiguration",
        financeBankAuthority: "FinanceBankAccount",
        backwardCompatibleDefaults: true,
      },
      updatedAt: setting?.updatedAt?.toISOString() ?? null,
    };
  }

  async getConfiguration(actor: AuthenticatedActor | undefined, outletId: string) {
    const businessId = this.requireBusinessId(actor);
    return this.buildResponse(businessId, outletId);
  }

  async updateConfiguration(
    actor: AuthenticatedActor | undefined,
    outletId: string,
    body: Record<string, unknown>,
  ) {
    const businessId = this.requireBusinessId(actor);
    const userId = this.cleanText(actor?.userId ?? actor?.id, 100) || null;
    const actorName = this.cleanText(actor?.email, 160) || "System";
    const outlet = await this.requireOutlet(businessId, outletId);
    if (outlet.status !== OutletStatus.ACTIVE) {
      throw new BadRequestException("Payment acceptance can be configured only for an active outlet.");
    }

    if (
      this.cleanText(body.confirmation, 80).toUpperCase() !==
      "SAVE PAYMENT SETTINGS"
    ) {
      throw new BadRequestException(
        'Confirmation must be "SAVE PAYMENT SETTINGS".',
      );
    }

    const currentSetting = await this.loadSetting(businessId, outletId);
    const expectedUpdatedAt = this.cleanText(body.expectedUpdatedAt, 80);
    if (
      expectedUpdatedAt &&
      currentSetting &&
      currentSetting.updatedAt.toISOString() !== expectedUpdatedAt
    ) {
      throw new ConflictException({
        code: "PAYMENT_CONFIGURATION_CHANGED",
        message:
          "Payment settings changed after this screen was loaded. Reload before saving.",
        currentUpdatedAt: currentSetting.updatedAt.toISOString(),
      });
    }

    const currentConfiguration =
      this.configurationFromSetting(currentSetting);
    const nextConfiguration = this.normalizeConfiguration({
      enabledMethods:
        body.enabledMethods ?? currentConfiguration.enabledMethods,
      methodOrder:
        body.methodOrder ?? currentConfiguration.methodOrder,
      cardTerminalProfiles:
        body.cardTerminalProfiles ?? currentConfiguration.cardTerminalProfiles,
      digitalProviders:
        body.digitalProviders ?? currentConfiguration.digitalProviders,
      bankTransferBankAccountIds:
        body.bankTransferBankAccountIds ??
        currentConfiguration.bankTransferBankAccountIds,
    });

    if (nextConfiguration.enabledMethods.length === 0) {
      throw new BadRequestException(
        "At least one received-tender payment method must remain enabled.",
      );
    }

    const enabledSet = new Set(nextConfiguration.enabledMethods);

    if (enabledSet.has(PaymentMethod.Card)) {
      const activeProfiles = nextConfiguration.cardTerminalProfiles.filter(
        (profile) => profile.enabled,
      );
      if (activeProfiles.length === 0) {
        throw new BadRequestException(
          "Card requires at least one enabled card terminal/acquirer profile.",
        );
      }
    }

    if (enabledSet.has(PaymentMethod.DigitalPayment)) {
      const activeProviders = nextConfiguration.digitalProviders.filter(
        (provider) => provider.enabled,
      );
      if (activeProviders.length === 0) {
        throw new BadRequestException(
          "E-Wallet requires at least one enabled provider.",
        );
      }
    }

    const canonicalBanks = await this.canonicalBankAccounts(businessId);
    const canonicalBankIds = new Set(canonicalBanks.map((bank) => bank.id));

    for (const bankAccountId of nextConfiguration.bankTransferBankAccountIds) {
      if (!canonicalBankIds.has(bankAccountId)) {
        throw new BadRequestException(
          "Bank Transfer destinations must be active canonical Finance bank accounts.",
        );
      }
    }

    if (
      enabledSet.has(PaymentMethod.BankTransfer) &&
      nextConfiguration.bankTransferBankAccountIds.length === 0
    ) {
      throw new BadRequestException(
        "Bank Transfer requires at least one canonical Finance bank account.",
      );
    }

    const existingConfigRoot = this.asObject(currentSetting?.config);
    const mergedConfig = {
      ...existingConfigRoot,
      [PAYMENT_CONFIGURATION_KEY]: nextConfiguration,
    } as Prisma.InputJsonValue;

    const updated = await this.prisma.$transaction(async (tx) => {
      const setting = currentSetting
        ? await tx.outletModuleSetting.update({
            where: { id: currentSetting.id },
            data: {
              config: mergedConfig,
              updatedByUserId: userId,
              updatedByName: actorName,
            },
          })
        : await tx.outletModuleSetting.create({
            data: {
              businessId,
              outletId,
              moduleKey: PlatformModuleKey.PAYMENTS,
              isEnabled: true,
              source: ModuleSettingSource.MANUAL,
              config: mergedConfig,
              updatedByUserId: userId,
              updatedByName: actorName,
            },
          });

      await tx.platformAuditLog.create({
        data: {
          actorUserId: userId,
          targetBusinessId: businessId,
          action: "OUTLET_PAYMENT_CONFIGURATION_UPDATED",
          entityType: "OutletModuleSetting",
          entityId: setting.id,
          description:
            "Outlet payment acceptance configuration updated.",
          beforeState: currentConfiguration as unknown as Prisma.InputJsonValue,
          afterState: nextConfiguration as unknown as Prisma.InputJsonValue,
          metadata: {
            outletId,
            outletName: outlet.name,
            storageAuthority:
              "OutletModuleSetting.config.PAYMENTS.paymentConfiguration",
            financeAuthorityChanged: false,
            historicalPaymentsChanged: false,
          },
        },
      });

      return setting;
    });

    return {
      ...(await this.buildResponse(businessId, outletId)),
      updatedAt: updated.updatedAt.toISOString(),
      message:
        "Outlet payment acceptance settings saved. Existing payment history and Finance authority were not changed.",
    };
  }

  async assertSettlementAllowed(
    businessId: string,
    requestedOutletId: unknown,
    requestedTerminalId: unknown,
    parts: SettlementPartLike[] | undefined,
  ) {
    const outlet = await this.resolveSettlementOutlet(
      businessId,
      requestedOutletId,
      requestedTerminalId,
    );
    const setting = await this.loadSetting(businessId, outlet.id);
    const configuration = this.configurationFromSetting(setting);
    const enabledMethods = new Set(configuration.enabledMethods);

    const configuredCardProfiles = configuration.cardTerminalProfiles.filter(
      (profile) => profile.enabled,
    );
    const configuredProviders = configuration.digitalProviders.filter(
      (provider) => provider.enabled,
    );
    const configuredBanks = await this.canonicalBankAccounts(businessId);
    const configuredBankMap = new Map(
      configuredBanks
        .filter((bank) => configuration.bankTransferBankAccountIds.includes(bank.id))
        .map((bank) => [bank.id, bank]),
    );

    const canonicalParts: SettlementPartLike[] = [];

    for (const part of Array.isArray(parts) ? parts : []) {
      const method = String(part?.method ?? "") as PaymentMethod;

      if (
        method === PaymentMethod.Credit ||
        method === PaymentMethod.Mixed ||
        !method
      ) {
        canonicalParts.push({ ...part });
        continue;
      }

      if (method === PaymentMethod.QR) {
        throw new BadRequestException({
          code: "LEGACY_QR_NEW_PAYMENT_RETIRED",
          message:
            "QR is retired for new payments. Use E-Wallet for eSewa, Fonepay, Khalti and other wallet/provider receipts.",
          outletId: outlet.id,
          method,
        });
      }

      if (!this.isConfigurableMethod(method)) {
        canonicalParts.push({ ...part });
        continue;
      }

      if (!enabledMethods.has(method)) {
        throw new BadRequestException({
          code: "OUTLET_PAYMENT_METHOD_DISABLED",
          message: `${this.paymentMethodLabel(method)} is disabled for ${outlet.name}. Choose an enabled payment method or update Outlet Settings.`,
          outletId: outlet.id,
          method,
        });
      }

      if (method === PaymentMethod.Card) {
        const acceptanceProfileId = this.cleanText(part.acceptanceProfileId, 100);
        const match = configuredCardProfiles.find(
          (profile) => profile.id === acceptanceProfileId,
        );
        if (!match) {
          throw new BadRequestException({
            code: "OUTLET_CARD_TERMINAL_PROFILE_NOT_CONFIGURED",
            message:
              "Select an enabled card terminal/acquirer profile configured for this outlet.",
            outletId: outlet.id,
            acceptanceProfileId: acceptanceProfileId || undefined,
          });
        }
        canonicalParts.push({
          ...part,
          acceptanceProfileId: match.id,
          provider: match.acquirer,
          merchantReference: match.merchantReference,
          terminalReference: match.terminalReference || match.label,
        });
        continue;
      }

      if (method === PaymentMethod.DigitalPayment) {
        const acceptanceProfileId = this.cleanText(part.acceptanceProfileId, 100);
        const provider = this.cleanText(part.provider, 80);
        const channel = String(part.channel ?? "") as PaymentChannel;
        const match = configuredProviders.find(
          (row) =>
            (acceptanceProfileId ? row.id === acceptanceProfileId : true) &&
            row.provider.toLowerCase() === provider.toLowerCase() &&
            row.channel === channel,
        );

        if (!match) {
          throw new BadRequestException({
            code: "OUTLET_DIGITAL_PROVIDER_NOT_CONFIGURED",
            message:
              "This E-Wallet provider is not enabled for the selected outlet.",
            outletId: outlet.id,
            provider: provider || undefined,
            channel: channel || undefined,
          });
        }
        canonicalParts.push({
          ...part,
          acceptanceProfileId: match.id,
          provider: match.provider,
          merchantReference: match.merchantReference,
        });
        continue;
      }

      if (method === PaymentMethod.BankTransfer) {
        const bankAccountId = this.cleanText(part.bankAccountId, 100);
        const bank = bankAccountId ? configuredBankMap.get(bankAccountId) : null;
        if (!bank) {
          throw new BadRequestException({
            code: "OUTLET_BANK_TRANSFER_DESTINATION_NOT_CONFIGURED",
            message:
              "This Bank Transfer destination is not enabled for the selected outlet.",
            outletId: outlet.id,
            bankAccountId: bankAccountId || undefined,
          });
        }
        canonicalParts.push({
          ...part,
          bankAccountId: bank.id,
          bankName: bank.bankName,
        });
        continue;
      }

      canonicalParts.push({ ...part });
    }

    return {
      outletId: outlet.id,
      enabledMethods: configuration.enabledMethods,
      parts: canonicalParts,
    };
  }
}

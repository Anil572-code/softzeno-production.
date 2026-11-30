import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AuditAction,
  PlatformModuleKey,
  PrintAgentStatus,
  PrintJobKind,
  PrintJobStatus,
  PrintableDocumentType,
  Prisma,
} from '@prisma/client';
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import {
  ClaimPrintJobsDto,
  CompletePrintJobDto,
  CreateDiagnosticPrintJobDto,
  CreatePrintAgentDto,
  CreateTestPrintJobDto,
  FailPrintJobDto,
  PrintAgentActionDto,
  PrintAgentHeartbeatDto,
  PrintJobAdminActionDto,
  PrintJobClaimDto,
  UpdatePrintAgentDto,
} from '../dto/print-runtime.dto';

type AuthUserContext = {
  id?: string;
  userId?: string;
  businessId?: string;
  role?: string;
  email?: string;
  name?: string;
};

type PrinterSnapshot = {
  id: string;
  name: string;
  code: string;
  connectionType:
    | 'WINDOWS_QUEUE'
    | 'NETWORK_ESC_POS'
    | 'DIAGNOSTIC_FILE';
  windowsQueueName: string | null;
  networkHost: string | null;
  networkPort: number | null;
  paperProfile: 'THERMAL_58' | 'THERMAL_80' | 'A4';
  roles: Array<
    | 'CUSTOMER_RECEIPT'
    | 'FINAL_INVOICE'
    | 'PROVISIONAL_BILL'
    | 'KITCHEN_KOT'
    | 'BAR_BOT'
    | 'PRODUCTION_TICKET'
    | 'REPORT'
  >;
  autoCut: boolean;
  cashDrawer: boolean;
  buzzer: boolean;
  status: 'ACTIVE' | 'INACTIVE';
};

type LegacyProductionRoutingSnapshot = {
  id: string;
  productionDepartmentId: string;
  primaryPrinterId: string | null;
  fallbackPrinterId: string | null;
  copies: number;
  autoFallback: boolean;
  enabled: boolean;
};

type ProductionPrintRouteSnapshot = {
  id: string;
  name: string;
  primaryPrinterId: string | null;
  mirrorPrinterIds: string[];
  fallbackPrinterId: string | null;
  copies: number;
  autoFallback: boolean;
  enabled: boolean;
};

type PrintableDocumentDispatchTarget = {
  outletId: string;
  documentType: PrintableDocumentType;
  jobKind: PrintJobKind;
  printer: PrinterSnapshot;
  copies: number;
  presentation: {
    showServerName: boolean;
    showTableName: boolean;
    headerText: string | null;
    footerText: string | null;
  };
};

type ProductionDispatchTicket = {
  id: string;
  businessDayId?: string | null;
  orderId: string;
  departmentId: string;
  ticketType: string;
  ticketNumber: number;
  createdAt?: Date | string;
  department?: {
    id?: string;
    name?: string;
  } | null;
  items?: Array<{
    quantity?: number;
    note?: string | null;
    orderItem?: {
      customName?: string | null;
      note?: string | null;
      menuItem?: {
        name?: string | null;
        category?: {
          name?: string | null;
        } | null;
      } | null;
    } | null;
  }>;
};

type ProductionDispatchOrder = {
  id: string;
  orderNumber: number;
  tableId?: string | null;
  table?: {
    id?: string;
    name?: string;
  } | null;
};

@Injectable()
export class PrintRuntimeService {
  constructor(private readonly prisma: PrismaService) {}

  private db() {
    return this.prisma as any;
  }

  private cleanText(value: unknown, maxLength = 160) {
    return String(value ?? '').trim().slice(0, maxLength);
  }

  private requireBusinessId(user?: AuthUserContext) {
    const businessId = this.cleanText(user?.businessId, 80);
    if (!businessId) {
      throw new ForbiddenException('Business context is required.');
    }
    return businessId;
  }

  private userId(user?: AuthUserContext) {
    // SessionUser exposes userId; accept id for older callers without
    // permitting conflicting identities to influence printer authority.
    const sessionUserId = this.cleanText(user?.userId, 80);
    const legacyUserId = this.cleanText(user?.id, 80);
    if (sessionUserId && legacyUserId && sessionUserId !== legacyUserId) {
      throw new ForbiddenException('Authenticated user identity mismatch.');
    }
    return sessionUserId || legacyUserId;
  }

  private isOwner(user?: AuthUserContext) {
    return this.cleanText(user?.role, 40).toUpperCase() === 'OWNER';
  }

  private assertSelectedOutlet(
    selectedOutletId: string | undefined,
    actualOutletId: string,
  ) {
    const selected = this.cleanText(selectedOutletId, 80);
    if (!selected) {
      throw new ForbiddenException('Current outlet context is required.');
    }
    if (selected !== actualOutletId) {
      throw new ForbiddenException(
        'Printer runtime authority is limited to the current outlet.',
      );
    }
  }

  private async requireOutletPermission(
    user: AuthUserContext | undefined,
    businessId: string,
    outletId: string,
    permission: 'settings.printer.view' | 'settings.printer.manage',
  ) {
    if (this.isOwner(user)) {
      return;
    }

    const userId = this.userId(user);
    if (!userId) {
      throw new ForbiddenException('Authenticated user identity is required.');
    }

    const access = await this.prisma.userOutletAccess.findFirst({
      where: {
        businessId,
        outletId,
        userId,
        isActive: true,
      },
      select: {
        permissions: true,
      },
    });

    if (!access || !hasPermission(access.permissions || [], permission)) {
      throw new ForbiddenException(`Permission required: ${permission}`);
    }
  }

  private userIdentity(user?: AuthUserContext) {
    return {
      userId: this.userId(user) || null,
      userName:
        this.cleanText(user?.name, 120) ||
        this.cleanText(user?.email, 120) ||
        'System',
    };
  }

  private async resolveOutlet(businessId: string, outletId?: string) {
    const cleanOutletId = this.cleanText(outletId, 80);
    const outlet = cleanOutletId
      ? await this.prisma.outlet.findFirst({
          where: {
            id: cleanOutletId,
            businessId,
            status: 'ACTIVE',
          },
        })
      : await this.prisma.outlet.findFirst({
          where: {
            businessId,
            status: 'ACTIVE',
          },
          orderBy: [
            { isDefault: 'desc' },
            { sortOrder: 'asc' },
            { createdAt: 'asc' },
          ],
        });

    if (!outlet) {
      throw new NotFoundException('Active outlet not found.');
    }
    return outlet;
  }

  private secretHash(secret: string) {
    return createHash('sha256').update(secret).digest('hex');
  }

  private secureEqualHex(left: string, right: string) {
    try {
      const leftBuffer = Buffer.from(left, 'hex');
      const rightBuffer = Buffer.from(right, 'hex');
      return (
        leftBuffer.length > 0 &&
        leftBuffer.length === rightBuffer.length &&
        timingSafeEqual(leftBuffer, rightBuffer)
      );
    } catch {
      return false;
    }
  }

  private contentHash(payload: unknown) {
    return createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
  }

  private publicAgent(agent: any) {
    const lastSeenAt = agent.lastSeenAt ? new Date(agent.lastSeenAt) : null;
    const online =
      agent.status === PrintAgentStatus.ACTIVE &&
      Boolean(lastSeenAt) &&
      Date.now() - Number(lastSeenAt?.getTime() ?? 0) <= 90_000;

    return {
      id: agent.id,
      businessId: agent.businessId,
      outletId: agent.outletId,
      name: agent.name,
      status: agent.status,
      agentVersion: agent.agentVersion ?? null,
      machineName: agent.machineName ?? null,
      discoveredQueues: Array.isArray(agent.discoveredQueues)
        ? agent.discoveredQueues
        : [],
      lastSeenAt: agent.lastSeenAt ?? null,
      lastClaimedAt: agent.lastClaimedAt ?? null,
      createdByUserId: agent.createdByUserId ?? null,
      createdByName: agent.createdByName ?? null,
      createdAt: agent.createdAt,
      updatedAt: agent.updatedAt,
      online,
      canDelete:
        !agent.lastSeenAt &&
        !agent.lastClaimedAt,
    };
  }

  private async authenticateAgent(
    agentId?: string,
    agentSecret?: string,
  ) {
    const cleanId = this.cleanText(agentId, 80);
    const cleanSecret = this.cleanText(agentSecret, 300);

    if (!cleanId || !cleanSecret) {
      throw new UnauthorizedException('Print Agent credentials are required.');
    }

    const agent = await this.db().printAgent.findUnique({
      where: { id: cleanId },
    });

    if (!agent || agent.status !== PrintAgentStatus.ACTIVE) {
      throw new UnauthorizedException('Print Agent is not active.');
    }

    const actualHash = this.secretHash(cleanSecret);
    if (!this.secureEqualHex(agent.secretHash, actualHash)) {
      throw new UnauthorizedException('Invalid Print Agent credentials.');
    }

    return agent;
  }

  private normalizePrinter(value: unknown): PrinterSnapshot | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    const raw = value as Record<string, unknown>;
    const connectionType = this.cleanText(raw.connectionType, 40);
    const paperProfile = this.cleanText(raw.paperProfile, 40);
    const status = this.cleanText(raw.status, 20);

    if (
      !['WINDOWS_QUEUE', 'NETWORK_ESC_POS'].includes(connectionType) ||
      !['THERMAL_58', 'THERMAL_80', 'A4'].includes(paperProfile) ||
      !['ACTIVE', 'INACTIVE'].includes(status)
    ) {
      return null;
    }

    const id = this.cleanText(raw.id, 80);
    const name = this.cleanText(raw.name, 80);
    const code = this.cleanText(raw.code, 40);
    if (!id || !name || !code) return null;

    return {
      id,
      name,
      code,
      connectionType: connectionType as PrinterSnapshot['connectionType'],
      windowsQueueName:
        this.cleanText(raw.windowsQueueName, 180) || null,
      networkHost: this.cleanText(raw.networkHost, 180) || null,
      networkPort:
        raw.networkPort === null || raw.networkPort === undefined
          ? null
          : Math.max(
              1,
              Math.min(65535, Math.trunc(Number(raw.networkPort) || 9100)),
            ),
      paperProfile: paperProfile as PrinterSnapshot['paperProfile'],
      roles: Array.from(
        new Set(
          (Array.isArray(raw.roles) ? raw.roles : [])
            .map((role) => this.cleanText(role, 40))
            .filter((role): role is PrinterSnapshot['roles'][number] =>
              [
                'CUSTOMER_RECEIPT',
                'FINAL_INVOICE',
                'PROVISIONAL_BILL',
                'KITCHEN_KOT',
                'BAR_BOT',
                'PRODUCTION_TICKET',
                'REPORT',
              ].includes(role),
            ),
        ),
      ),
      autoCut: Boolean(raw.autoCut),
      cashDrawer: Boolean(raw.cashDrawer),
      buzzer: Boolean(raw.buzzer),
      status: status as PrinterSnapshot['status'],
    };
  }

  private async readPrinterSnapshot(
    businessId: string,
    outletId: string,
    printerId: string,
  ) {
    const setting = await this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId,
          moduleKey: PlatformModuleKey.SETTINGS,
        },
      },
      select: {
        businessId: true,
        config: true,
      },
    });

    if (!setting || setting.businessId !== businessId) {
      throw new NotFoundException(
        'Printer settings are not configured for this outlet.',
      );
    }

    const root =
      setting.config &&
      typeof setting.config === 'object' &&
      !Array.isArray(setting.config)
        ? (setting.config as Record<string, unknown>)
        : {};
    const printerBilling =
      root.printerBilling &&
      typeof root.printerBilling === 'object' &&
      !Array.isArray(root.printerBilling)
        ? (root.printerBilling as Record<string, unknown>)
        : {};
    const printers = Array.isArray(printerBilling.printers)
      ? printerBilling.printers
      : [];

    for (const candidate of printers) {
      const printer = this.normalizePrinter(candidate);
      if (printer?.id === printerId) {
        if (printer.status !== 'ACTIVE') {
          throw new BadRequestException('Selected printer is inactive.');
        }
        return printer;
      }
    }

    throw new NotFoundException(
      'Selected printer is not registered in this outlet.',
    );
  }

  private async audit(params: {
    businessId: string;
    userId: string | null;
    action: AuditAction;
    entityType: string;
    entityId: string;
    description: string;
    metadata?: Record<string, unknown>;
  }) {
    await this.prisma.auditLog.create({
      data: {
        businessId: params.businessId,
        userId: params.userId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        description: params.description,
        metadata: (params.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
  }


  private normalizeLegacyProductionRoute(
    value: unknown,
  ): LegacyProductionRoutingSnapshot | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    const raw = value as Record<string, unknown>;
    const id = this.cleanText(raw.id, 80);
    const productionDepartmentId = this.cleanText(
      raw.productionDepartmentId,
      80,
    );

    if (!productionDepartmentId) {
      return null;
    }

    return {
      id: id || `route:${productionDepartmentId}`,
      productionDepartmentId,
      primaryPrinterId: this.cleanText(raw.primaryPrinterId, 80) || null,
      fallbackPrinterId: this.cleanText(raw.fallbackPrinterId, 80) || null,
      copies: Math.min(
        3,
        Math.max(1, Math.trunc(Number(raw.copies) || 1)),
      ),
      autoFallback: Boolean(raw.autoFallback),
      enabled: Boolean(raw.enabled),
    };
  }

  private normalizeProductionPrintRoute(
    value: unknown,
  ): ProductionPrintRouteSnapshot | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    const raw = value as Record<string, unknown>;
    const id = this.cleanText(raw.id, 80);
    const name = this.cleanText(raw.name, 80);
    if (!id || !name) return null;

    const mirrorPrinterIds = Array.from(
      new Set(
        (Array.isArray(raw.mirrorPrinterIds) ? raw.mirrorPrinterIds : [])
          .map((printerId) => this.cleanText(printerId, 80))
          .filter(Boolean),
      ),
    );

    return {
      id,
      name,
      primaryPrinterId: this.cleanText(raw.primaryPrinterId, 80) || null,
      mirrorPrinterIds,
      fallbackPrinterId: this.cleanText(raw.fallbackPrinterId, 80) || null,
      copies: Math.min(
        3,
        Math.max(1, Math.trunc(Number(raw.copies) || 1)),
      ),
      autoFallback: Boolean(raw.autoFallback),
      enabled: Boolean(raw.enabled),
    };
  }

  private productionTicketContent(params: {
    order: ProductionDispatchOrder;
    ticket: ProductionDispatchTicket;
    note?: string | null;
  }) {
    const { order, ticket } = params;
    const ticketType =
      this.cleanText(ticket.ticketType, 10).toUpperCase() === 'BOT'
        ? 'BOT'
        : 'KOT';
    const destination =
      ticketType === 'BOT' ? 'BAR' : 'KITCHEN';
    const departmentName =
      this.cleanText(ticket.department?.name, 100) ||
      (ticketType === 'BOT' ? 'Bar' : 'Kitchen');
    const tableName =
      this.cleanText(order.table?.name, 120) ||
      'Take-away / Counter';
    const lines: string[] = [
      `${ticketType} - ${destination} TICKET`,
      '================================',
      `Ticket: ${ticketType}-${ticket.ticketNumber}`,
      `Order: ${order.orderNumber}`,
      `Table: ${tableName}`,
      `Department: ${departmentName}`,
    ];

    const createdAt = ticket.createdAt
      ? new Date(ticket.createdAt)
      : null;
    if (createdAt && !Number.isNaN(createdAt.getTime())) {
      lines.push(`Created: ${createdAt.toISOString()}`);
    }

    lines.push('--------------------------------');

    const items = Array.isArray(ticket.items) ? ticket.items : [];
    let totalQuantity = 0;

    items.forEach((item, index) => {
      const quantity = Math.max(
        1,
        Math.trunc(Number(item.quantity) || 1),
      );
      totalQuantity += quantity;

      const itemName =
        this.cleanText(item.orderItem?.customName, 160) ||
        this.cleanText(item.orderItem?.menuItem?.name, 160) ||
        'Item';
      const category = this.cleanText(
        item.orderItem?.menuItem?.category?.name,
        120,
      );
      const itemNote = this.cleanText(item.note, 500);

      lines.push(`${index + 1}. ${quantity} x ${itemName}`);

      if (category) {
        lines.push(`   ${category}`);
      }
      if (itemNote) {
        lines.push(`   NOTE: ${itemNote}`);
      }
    });

    lines.push('--------------------------------');
    lines.push(
      `Items: ${items.length} | Qty: ${totalQuantity}`,
    );

    const orderNote = this.cleanText(params.note, 500);
    if (orderNote) {
      lines.push('--------------------------------');
      lines.push(`ORDER NOTE: ${orderNote}`);
    }

    lines.push('================================');
    lines.push(`*** ${destination} COPY ***`);

    return lines.join('\n');
  }

  private record(value: unknown): Record<string, any> {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, any>)
      : {};
  }

  private list(value: unknown): Array<Record<string, any>> {
    return Array.isArray(value)
      ? value
          .filter(
            (entry) =>
              entry &&
              typeof entry === 'object' &&
              !Array.isArray(entry),
          )
          .map((entry) => entry as Record<string, any>)
      : [];
  }

  private snapshotText(value: unknown, maxLength = 500) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') return '';
    return String(value).trim().slice(0, maxLength);
  }

  private snapshotDateTime(value: unknown) {
    const clean = this.snapshotText(value, 120);
    if (!clean) return '';
    const parsed = new Date(clean);
    if (Number.isNaN(parsed.getTime())) return clean;
    const pad = (part: number) => String(part).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
  }

  private agentSupportsPrintableDocumentJobs(
    version: unknown,
  ) {
    const clean = this.cleanText(version, 80);
    const match = clean.match(/^(\d+)\.(\d+)(?:\.|$)/);
    if (!match) return false;

    const major = Number(match[1]);
    const minor = Number(match[2]);

    return major > 2 || (major === 2 && minor >= 4);
  }

  private jobRequiresModernDocumentAgent(jobKind: PrintJobKind) {
    switch (jobKind) {
      case PrintJobKind.CUSTOMER_RECEIPT:
      case PrintJobKind.PROVISIONAL_BILL:
      case PrintJobKind.FINAL_INVOICE:
      case PrintJobKind.FINAL_INVOICE_COPY:
      case PrintJobKind.PAYMENT_RECEIPT:
      case PrintJobKind.CREDIT_NOTE:
      case PrintJobKind.SALES_RETURN:
      case PrintJobKind.REPORT:
        return true;
      case PrintJobKind.KOT:
      case PrintJobKind.BOT:
      case PrintJobKind.TEST:
        return false;
      default:
        return false;
    }
  }

  private printerSupportsJobKind(
    printer: PrinterSnapshot,
    jobKind: PrintJobKind,
  ) {
    if (jobKind === PrintJobKind.TEST) return true;
    if (jobKind === PrintJobKind.KOT) {
      return (
        printer.roles.includes('KITCHEN_KOT') ||
        printer.roles.includes('PRODUCTION_TICKET')
      );
    }
    if (jobKind === PrintJobKind.BOT) {
      return (
        printer.roles.includes('BAR_BOT') ||
        printer.roles.includes('PRODUCTION_TICKET')
      );
    }
    if (
      jobKind === PrintJobKind.CUSTOMER_RECEIPT ||
      jobKind === PrintJobKind.PAYMENT_RECEIPT
    ) {
      return printer.roles.includes('CUSTOMER_RECEIPT');
    }
    if (
      jobKind === PrintJobKind.FINAL_INVOICE ||
      jobKind === PrintJobKind.FINAL_INVOICE_COPY ||
      jobKind === PrintJobKind.CREDIT_NOTE ||
      jobKind === PrintJobKind.SALES_RETURN
    ) {
      return printer.roles.includes('FINAL_INVOICE');
    }
    if (jobKind === PrintJobKind.PROVISIONAL_BILL) {
      return printer.roles.includes('PROVISIONAL_BILL');
    }
    if (jobKind === PrintJobKind.REPORT) {
      return printer.roles.includes('REPORT');
    }
    return false;
  }

  private agentCanReachPrinter(agent: any, printer: PrinterSnapshot) {
    if (printer.connectionType !== 'WINDOWS_QUEUE') return true;

    const queue = this.cleanText(
      printer.windowsQueueName,
      180,
    ).toLowerCase();
    if (!queue) return false;

    const discovered = Array.isArray(agent?.discoveredQueues)
      ? agent.discoveredQueues
          .map((value: unknown) =>
            this.cleanText(value, 180).toLowerCase(),
          )
          .filter(Boolean)
      : [];

    return discovered.includes(queue);
  }

  private agentCanProcessJob(agent: any, job: any) {
    const payload = this.record(job?.payload);
    if (Boolean(payload.diagnosticOnly)) return true;

    const jobKind = job?.jobKind as PrintJobKind;
    if (
      this.jobRequiresModernDocumentAgent(jobKind) &&
      !this.agentSupportsPrintableDocumentJobs(agent?.agentVersion)
    ) {
      return false;
    }

    const primaryPrinter = this.normalizePrinter(payload.printerSnapshot);
    if (
      primaryPrinter &&
      this.printerSupportsJobKind(primaryPrinter, jobKind) &&
      this.agentCanReachPrinter(agent, primaryPrinter)
    ) {
      return true;
    }

    if (!Boolean(payload.autoFallback)) return false;

    const fallbackPrinter = this.normalizePrinter(
      payload.fallbackPrinterSnapshot,
    );
    return Boolean(
      fallbackPrinter &&
        this.printerSupportsJobKind(fallbackPrinter, jobKind) &&
        this.agentCanReachPrinter(agent, fallbackPrinter),
    );
  }

  private printableWidth(
    paperProfile: PrinterSnapshot['paperProfile'],
  ) {
    if (paperProfile === 'THERMAL_58') return 32;
    if (paperProfile === 'A4') return 80;
    return 48;
  }

  private centeredText(value: string, width: number) {
    const clean = value.trim();
    if (!clean || clean.length >= width) return clean;
    const left = Math.max(
      0,
      Math.floor((width - clean.length) / 2),
    );
    return `${' '.repeat(left)}${clean}`;
  }

  private labelValue(
    label: string,
    value: unknown,
    width: number,
  ) {
    const cleanValue = this.snapshotText(value, 300);
    if (!cleanValue) return '';
    const prefix = `${label}: `;
    if (prefix.length + cleanValue.length <= width) {
      return `${prefix}${cleanValue}`;
    }
    return `${label}:\n${cleanValue}`;
  }

  private fiscalInvoicePaymentMethodLabel(value: unknown, snapshot: Record<string, any>) {
    const parts = this.list(snapshot.parts);
    const tenderName = (source: Record<string, any>): string => {
      const method = this.snapshotText(source.method, 80).toUpperCase().replace(/[\s_-]+/g, '');
      const channel = this.snapshotText(source.channel, 80).toUpperCase().replace(/[\s_-]+/g, '');
      const provider = this.snapshotText(source.provider, 32);
      if (method === 'CASH') return 'Cash';
      if (method === 'CARD') return 'Card';
      if (method === 'BANKTRANSFER') return 'Bank Transfer';
      if (method === 'CHEQUE' || method === 'CHECK') return 'Cheque';
      if (method === 'CREDIT') return 'Credit / Account';
      if (method === 'QR') return provider ? `QR (${provider})` : 'QR Payment';
      if (method === 'DIGITALPAYMENT' || method === 'EWALLET') {
        const label = channel === 'WALLET' || provider ? 'E-Wallet' : 'Digital Payment';
        return provider ? `${label} (${provider})` : label;
      }
      if (method === 'MIXED') return 'Mixed';
      return '';
    };
    const names = [...new Set(parts.map((part) => tenderName(this.record(part))).filter(Boolean))];
    if (names.length > 1) return `Mixed (${names.join(' + ')})`;
    if (names.length === 1) return names[0];
    const recorded = tenderName(snapshot);
    if (recorded && recorded !== 'Mixed') return recorded;
    if (recorded === 'Mixed') return 'Mixed (details unavailable)';
    const fiscal = this.snapshotText(value, 80).trim().toUpperCase().replace(/[\s_-]+/g, '');
    if (fiscal === 'CASH') return 'Cash';
    if (fiscal === 'CHEQUE' || fiscal === 'CHECK') return 'Cheque';
    if (fiscal === 'CREDIT' || fiscal === 'CREDITOR') return 'Credit / Account';
    return 'Payment method not recorded';
  }

  private integerToNepalCurrencyWords(value: number): string {
    const ones = [
      '',
      'One',
      'Two',
      'Three',
      'Four',
      'Five',
      'Six',
      'Seven',
      'Eight',
      'Nine',
      'Ten',
      'Eleven',
      'Twelve',
      'Thirteen',
      'Fourteen',
      'Fifteen',
      'Sixteen',
      'Seventeen',
      'Eighteen',
      'Nineteen',
    ];
    const tens = [
      '',
      '',
      'Twenty',
      'Thirty',
      'Forty',
      'Fifty',
      'Sixty',
      'Seventy',
      'Eighty',
      'Ninety',
    ];
    const underThousand = (input: number) => {
      let n = Math.floor(Math.max(0, input));
      const parts: string[] = [];
      if (n >= 100) {
        parts.push(`${ones[Math.floor(n / 100)]} Hundred`);
        n %= 100;
      }
      if (n >= 20) {
        parts.push(tens[Math.floor(n / 10)]);
        n %= 10;
      }
      if (n > 0) parts.push(ones[n]);
      return parts.join(' ');
    };
    const n = Math.floor(Math.max(0, value));
    if (n === 0) return 'Zero';
    if (n < 1000) return underThousand(n);
    const parts: string[] = [];
    const crore = Math.floor(n / 10_000_000);
    const lakh = Math.floor((n % 10_000_000) / 100_000);
    const thousand = Math.floor((n % 100_000) / 1000);
    const remainder = n % 1000;
    if (crore > 0) {
      parts.push(`${this.integerToNepalCurrencyWords(crore)} Crore`);
    }
    if (lakh > 0) parts.push(`${underThousand(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${underThousand(thousand)} Thousand`);
    if (remainder > 0) parts.push(underThousand(remainder));
    return parts.join(' ');
  }

  private formatNepalCurrencyInWords(value: unknown) {
    const numeric = Number(value ?? 0);
    const safe = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
    const minorUnits = Math.round(safe * 100);
    const rupees = Math.floor(minorUnits / 100);
    const paisa = minorUnits % 100;
    const rupeesText = this.integerToNepalCurrencyWords(rupees);
    const paisaText =
      paisa > 0
        ? ` and Paisa ${this.integerToNepalCurrencyWords(paisa)}`
        : '';
    return `Rupees ${rupeesText}${paisaText} Only`;
  }

  private resolveDocumentJobKind(
    documentType: PrintableDocumentType,
  ) {
    if (documentType === PrintableDocumentType.CUSTOMER_RECEIPT) {
      return PrintJobKind.CUSTOMER_RECEIPT;
    }
    if (documentType === PrintableDocumentType.PROVISIONAL_BILL) {
      return PrintJobKind.PROVISIONAL_BILL;
    }
    if (documentType === PrintableDocumentType.FINAL_TAX_INVOICE) {
      return PrintJobKind.FINAL_INVOICE;
    }
    if (
      documentType ===
      PrintableDocumentType.FINAL_TAX_INVOICE_COPY
    ) {
      return PrintJobKind.FINAL_INVOICE_COPY;
    }
    return null;
  }

  private documentPrinterPolicy(params: {
    documentType: PrintableDocumentType;
    printerBilling: Record<string, unknown>;
    activePrinters: Map<string, PrinterSnapshot>;
  }): PrintableDocumentDispatchTarget | null {
    const jobKind = this.resolveDocumentJobKind(
      params.documentType,
    );
    if (!jobKind) return null;

    const policy = this.record(
      params.printerBilling.documentPolicy,
    );

    let printerId = '';
    let copies = 1;

    if (
      params.documentType ===
      PrintableDocumentType.CUSTOMER_RECEIPT
    ) {
      printerId = this.cleanText(
        policy.customerReceiptPrinterId,
        80,
      );
      copies = Math.min(
        3,
        Math.max(
          1,
          Math.trunc(Number(policy.receiptCopies) || 1),
        ),
      );
    } else if (
      params.documentType ===
      PrintableDocumentType.PROVISIONAL_BILL
    ) {
      printerId = this.cleanText(
        policy.provisionalBillPrinterId,
        80,
      );
      copies = Math.min(
        3,
        Math.max(
          1,
          Math.trunc(
            Number(policy.provisionalBillCopies) || 1,
          ),
        ),
      );
    } else {
      printerId = this.cleanText(
        policy.finalInvoicePrinterId,
        80,
      );
      // Fiscal original and Copy of Original are each one
      // governed physical document. Extra copies use the
      // existing audited Copy of Original lifecycle.
      copies = 1;
    }

    if (!printerId) return null;

    const printer =
      params.activePrinters.get(printerId) ?? null;
    if (!printer || !this.printerSupportsJobKind(printer, jobKind)) return null;

    return {
      outletId: '',
      documentType: params.documentType as
        PrintableDocumentDispatchTarget['documentType'],
      jobKind: jobKind as
        PrintableDocumentDispatchTarget['jobKind'],
      printer,
      copies,
      presentation: {
        showServerName:
          policy.showServerName === undefined
            ? true
            : Boolean(policy.showServerName),
        showTableName:
          policy.showTableName === undefined
            ? true
            : Boolean(policy.showTableName),
        headerText:
          this.cleanText(policy.headerText, 240) || null,
        footerText:
          this.cleanText(policy.footerText, 240) || null,
      },
    };
  }

  private printableDocumentContent(params: {
    document: any;
    target: PrintableDocumentDispatchTarget;
  }) {
    const document = params.document;
    const width = this.printableWidth(
      params.target.printer.paperProfile,
    );
    const divider = '-'.repeat(width);
    const strongDivider = '='.repeat(width);
    const business = this.record(document.businessSnapshot);
    const customer = this.record(document.customerSnapshot);
    const totals = this.record(document.totalsSnapshot);
    const payment = this.record(document.paymentSnapshot);
    const tax = this.record(document.taxSnapshot);
    const render = this.record(document.renderData);
    const renderOrder = this.record(render.order);
    const renderTransaction = this.record(
      render.transaction,
    );
    const renderInvoice = this.record(render.invoice);
    const renderTable = this.record(renderOrder.table);
    const invoiceOrder = this.record(renderInvoice.order);
    const invoiceTable = this.record(invoiceOrder.table);
    const items = this.list(document.itemSnapshot);
    const isFinalTaxInvoice =
      document.documentType === PrintableDocumentType.FINAL_TAX_INVOICE ||
      document.documentType === PrintableDocumentType.FINAL_TAX_INVOICE_COPY;
    const isFinalTaxInvoiceCopy =
      document.documentType === PrintableDocumentType.FINAL_TAX_INVOICE_COPY;
    const isCorrectionDocument =
      document.documentType === PrintableDocumentType.CREDIT_NOTE ||
      document.documentType === PrintableDocumentType.SALES_RETURN;
    const correction = this.record(
      document.documentType === PrintableDocumentType.CREDIT_NOTE
        ? render.creditNote : render.salesReturn,
    );
    const correctionSource = this.record(this.record(render.source).sourceInvoice);
    // Read archived evidence only. Missing historical fields must not be guessed.
    const correctionDate = (value: unknown) => {
      const clean = this.snapshotText(value, 120);
      if (!clean) return 'Not recorded';
      const date = new Date(clean);
      if (!Number.isFinite(date.getTime())) return 'Not recorded';
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit',
        day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(date);
    };
    const isTakeawayFinalInvoice = Boolean(
      isFinalTaxInvoice && !invoiceOrder.tableId && !invoiceTable.name,
    );
    const rawPaymentMode = this.snapshotText(tax.paymentMode, 80);
    const paymentAtIssueLabel =
      this.fiscalInvoicePaymentMethodLabel(rawPaymentMode, payment);

    const businessName =
      this.snapshotText(
        business.legalName ??
          business.name ??
          business.registeredSellerName,
        180,
      ) || 'BUSINESS';
    const secondaryName = this.snapshotText(
      business.outletDisplayName ??
        business.registeredTradeName,
      180,
    );
    const panVat = this.snapshotText(
      business.panOrVat ??
        business.panVatNo,
      100,
    );
    const address = this.snapshotText(
      business.address ??
        business.registeredAddress,
      300,
    );
    const phone = this.snapshotText(
      business.phone,
      100,
    );

    const documentTitle =
      this.snapshotText(document.title, 180) ||
      this.snapshotText(document.documentType, 80) ||
      'DOCUMENT';
    const documentNumber =
      this.snapshotText(document.documentNumber, 120) ||
      this.snapshotText(
        tax.invoiceCode ??
          tax.referenceInvoiceCode,
        120,
      );
    const printNumber = this.snapshotText(
      document.printNumber,
      30,
    );
    const copyTag = this.snapshotText(
      render.copyTag ?? render.copyLabel,
      180,
    );
    const reprintReason = this.snapshotText(
      render.reprintReason,
      300,
    );

    const orderNumber = this.snapshotText(
      renderOrder.orderNumber ??
        renderTransaction.orderNumber ??
        renderInvoice.orderNumber,
      120,
    );
    const tableName = this.snapshotText(
      renderTable.name ?? invoiceTable.name ??
        renderTransaction.tableName,
      160,
    );
    const serverName = this.snapshotText(
      this.record(render.printedBy).name ??
        renderTransaction.cashierName,
      160,
    );
    const invoiceCreatedBy = this.record(renderInvoice.createdByUser);
    const billedByName = this.snapshotText(
      invoiceCreatedBy.name ??
        invoiceCreatedBy.email ??
        renderTransaction.cashierName ??
        serverName,
      160,
    );

    const lines: string[] = [];

    if (params.target.presentation.headerText) {
      lines.push(
        this.centeredText(
          params.target.presentation.headerText,
          width,
        ),
      );
    }

    lines.push(this.centeredText(businessName, width));
    if (
      secondaryName &&
      secondaryName.toLowerCase() !==
        businessName.toLowerCase()
    ) {
      lines.push(
        this.centeredText(secondaryName, width),
      );
    }
    if (address) {
      lines.push(this.centeredText(address, width));
    }
    if (panVat) {
      lines.push(
        this.centeredText(`PAN/VAT: ${panVat}`, width),
      );
    }
    if (phone) {
      lines.push(
        this.centeredText(`Phone: ${phone}`, width),
      );
    }

    lines.push(strongDivider);
    lines.push(
      this.centeredText(documentTitle, width),
    );

    if (copyTag) {
      lines.push(this.centeredText(copyTag, width));
    }

    if (
      document.documentType ===
      PrintableDocumentType.PROVISIONAL_BILL
    ) {
      lines.push(
        this.centeredText('NOT A TAX INVOICE', width),
      );
    }
    if (
      document.documentType ===
      PrintableDocumentType.CUSTOMER_RECEIPT
    ) {
      lines.push(
        this.centeredText('NOT A TAX INVOICE', width),
      );
    }

    lines.push(strongDivider);

    const metaLines = (
      isFinalTaxInvoice
        ? [
            this.labelValue('Invoice No', documentNumber, width),
            this.labelValue('Order No', orderNumber, width),
            params.target.presentation.showTableName
              ? this.labelValue(
                  isTakeawayFinalInvoice ? 'Fulfillment' : 'Table',
                  isTakeawayFinalInvoice ? 'Take-away' : tableName,
                  width,
                )
              : '',
            params.target.presentation.showServerName
              ? this.labelValue('Billed By', billedByName, width)
              : '',
            this.labelValue(
              'Transaction Date',
              this.snapshotDateTime(tax.transactionAt),
              width,
            ),
            this.labelValue(
              'Invoice Issue Date',
              this.snapshotDateTime(tax.invoiceIssuedAt),
              width,
            ),
            this.labelValue(
              'Method of Payment',
              paymentAtIssueLabel,
              width,
            ),
          ]
        : isCorrectionDocument
          ? [
              this.labelValue('Correction No', documentNumber, width),
              this.labelValue('Print No', printNumber, width),
              this.labelValue('Fiscal Year', tax.fiscalYear ?? correction.fiscalYear, width),
              this.labelValue('Issued (NPT)', correctionDate(tax.issuedAt ?? correction.issuedAt), width),
              this.labelValue('Issued By', correction.issuedByName ?? 'Not recorded', width),
              this.labelValue('Original Invoice', tax.referenceInvoiceCode ?? correction.sourceInvoiceCode ?? correctionSource.invoiceCode ?? 'Not recorded', width),
              this.labelValue('Original Issue (NPT)', correctionDate(tax.referenceInvoiceIssuedAt ?? correction.sourceInvoiceIssuedAt ?? correctionSource.finalizedAt), width),
              this.labelValue('Original Transaction (NPT)', correctionDate(tax.referenceInvoiceTransactionAt ?? correction.sourceInvoiceTransactionAt ?? correctionSource.transactionAt), width),
              this.labelValue('Reason', correction.reason ?? 'Not recorded', width),
              ...(typeof correction.reason === 'string' && correction.reason.trim().length > 300
                ? ['Full reason retained in archive.'] : []),
              this.labelValue('Printed', document.printedAt, width),
            ]
          : [
            this.labelValue(
              document.documentType === PrintableDocumentType.PROVISIONAL_BILL
                ? 'Bill No'
                : 'Invoice / Ref',
              documentNumber,
              width,
            ),
            this.labelValue('Print No', printNumber, width),
            this.labelValue('Fiscal Year', tax.fiscalYear, width),
            this.labelValue('Order No', orderNumber, width),
            params.target.presentation.showTableName
              ? this.labelValue('Table', tableName, width)
              : '',
            // Keep staff attribution in the internal archive, not on customer estimates.
            document.documentType !== PrintableDocumentType.PROVISIONAL_BILL &&
            params.target.presentation.showServerName
              ? this.labelValue('Staff', serverName, width)
              : '',
            this.labelValue(
              'Transaction Date',
              this.snapshotDateTime(tax.transactionAt),
              width,
            ),
            this.labelValue(
              'Invoice Issued',
              this.snapshotDateTime(tax.invoiceIssuedAt),
              width,
            ),
            document.documentType === PrintableDocumentType.CUSTOMER_RECEIPT ||
            document.documentType === PrintableDocumentType.PAYMENT_RECEIPT
              ? this.labelValue('Payment Method', this.fiscalInvoicePaymentMethodLabel(tax.paymentMode, payment), width)
              : '',
            this.labelValue('Printed', document.printedAt, width),
          ]
    ).filter(Boolean);

    lines.push(...metaLines);

    const customerName = this.snapshotText(
      customer.customerName ?? (isCorrectionDocument ? correction.customerName : null),
      180,
    );
    const customerPhone = this.snapshotText(
      customer.customerPhone ?? (isCorrectionDocument ? correction.customerPhone : null),
      100,
    );
    const customerPan = this.snapshotText(
      customer.customerPanOrVat ?? (isCorrectionDocument ? correction.customerPanOrVat : null),
      100,
    );
    const customerAddress = this.snapshotText(
      customer.customerAddress ?? (isCorrectionDocument ? correction.customerAddress : null),
      240,
    );

    if (isFinalTaxInvoice) {
      lines.push(divider);
      lines.push(
        this.labelValue(
          'Customer Name',
          customerName || 'Walk-in Customer',
          width,
        ),
      );
      lines.push(
        this.labelValue(
          'Customer Address',
          customerAddress || 'N/A',
          width,
        ),
      );
      lines.push(
        this.labelValue(
          'Customer PAN / VAT',
          customerPan || 'N/A',
          width,
        ),
      );
      if (customerPhone) {
        lines.push(
          this.labelValue(
            'Phone',
            customerPhone,
            width,
          ),
        );
      }
    } else if (
      customerName ||
      customerPhone ||
      customerPan ||
      customerAddress
    ) {
      lines.push(divider);
      if (customerName) {
        lines.push(this.labelValue('Customer', customerName, width));
      }
      if (customerPan) {
        lines.push(this.labelValue('Customer PAN/VAT', customerPan, width));
      }
      if (customerPhone) {
        lines.push(this.labelValue('Phone', customerPhone, width));
      }
      if (customerAddress) {
        lines.push(this.labelValue('Address', customerAddress, width));
      }
    }

    lines.push(divider);
    lines.push('ITEMS');

    if (items.length === 0) {
      lines.push('No item snapshot available.');
    } else {
      items.forEach((item, index) => {
        const name =
          this.snapshotText(
            item.itemName ??
              item.name ??
              item.customName,
            240,
          ) || 'Item';
        const quantity =
          this.snapshotText(
            item.quantity ?? item.qty,
            40,
          ) || '1';
        const rate = this.snapshotText(
          item.unitPrice ?? item.rate,
          80,
        );
        const amount = this.snapshotText(
          item.totalPrice ??
            item.amount ??
            item.lineTotal,
          80,
        );
        const hsCode = this.snapshotText(
          item.hsCodeSnapshot ?? item.hsCode,
          40,
        );

        lines.push(`${index + 1}. ${quantity} x ${name}`);
        if (hsCode) {
          lines.push(`   HS Code: ${hsCode}`);
        }
        if (rate) {
          lines.push(`   Rate: Rs. ${rate}`);
        }
        if (amount) {
          lines.push(`   Amount: Rs. ${amount}`);
        }
      });
    }

    lines.push(divider);

    const amountNumber = (value: unknown) => {
      const parsed = Number(value ?? 0);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const trimPercent = (value: number) =>
      value.toFixed(4).replace(/\.?0+$/, '');
    const discountNumber = amountNumber(totals.discountAmount);
    const discountRateNumber = amountNumber(totals.discountRatePercent);
    const taxableNumber = amountNumber(totals.taxableAmount);
    const nonTaxableNumber = amountNumber(totals.nonTaxableAmount);
    const vatNumber = amountNumber(totals.vatAmount);
    const rawVatRateNumber = amountNumber(totals.vatRate);
    const vatPercent =
      rawVatRateNumber > 0 && rawVatRateNumber <= 1
        ? rawVatRateNumber * 100
        : rawVatRateNumber;
    const customerReliefNumber = amountNumber(
      totals.customerReliefAmount,
    );
    const hasCustomerRelief = customerReliefNumber > 0;
    const customerPayable = totals.customerPayableAmount ?? totals.grandTotal;
    const totalRows: Array<[string, string]> = [];
    const correctionMoney = (value: unknown) => {
      const recorded = this.snapshotText(value, 100);
      return recorded && Number.isFinite(Number(recorded))
        ? `Rs. ${recorded}` : 'Not recorded';
    };

    if (discountNumber > 0) {
      const subtotalText = this.snapshotText(totals.subtotal, 100);
      if (subtotalText) {
        totalRows.push(['Pre-tax Basis', `Rs. ${subtotalText}`]);
      }
    }
    if (isFinalTaxInvoice) {
      totalRows.push([
        'Discount %',
        `${Number.isFinite(discountRateNumber) ? discountRateNumber.toFixed(2) : '0.00'}%`,
      ]);
    } else if (discountRateNumber > 0) {
      totalRows.push([
        'Discount Rate',
        `${trimPercent(discountRateNumber)}%`,
      ]);
    }
    if (discountNumber > 0) {
      totalRows.push([
        isFinalTaxInvoice ? 'Discount Amount' : 'Discount',
        `- Rs. ${this.snapshotText(totals.discountAmount, 100)}`,
      ]);
    }
    if (isFinalTaxInvoice || isCorrectionDocument || taxableNumber > 0) {
      totalRows.push([
        'Taxable Amount',
        isCorrectionDocument ? correctionMoney(totals.taxableAmount) : `Rs. ${this.snapshotText(totals.taxableAmount, 100) || '0.00'}`,
      ]);
    }
    if (nonTaxableNumber > 0 || isCorrectionDocument) {
      totalRows.push([
        'Non-taxable Amount',
        isCorrectionDocument ? correctionMoney(totals.nonTaxableAmount) : `Rs. ${this.snapshotText(totals.nonTaxableAmount, 100) || '0.00'}`,
      ]);
    }
    if (isFinalTaxInvoice || isCorrectionDocument || vatNumber > 0) {
      totalRows.push([
        isCorrectionDocument ? 'VAT' : vatPercent > 0 ? `VAT ${trimPercent(vatPercent)}%` : 'VAT 13%',
        isCorrectionDocument ? correctionMoney(totals.vatAmount) : `Rs. ${this.snapshotText(totals.vatAmount, 100) || '0.00'}`,
      ]);
    }
    totalRows.push([
      isFinalTaxInvoice
        ? 'Total'
        : hasCustomerRelief
          ? 'Invoice Total'
          : 'Grand Total',
      isCorrectionDocument ? correctionMoney(totals.grandTotal) : `Rs. ${this.snapshotText(totals.grandTotal, 100) || '0.00'}`,
    ]);
    if (hasCustomerRelief) {
      totalRows.push([
        'NC / Complimentary Relief',
        `- Rs. ${this.snapshotText(totals.customerReliefAmount, 100)}`,
      ]);
      totalRows.push([
        'Amount Payable',
        `Rs. ${this.snapshotText(customerPayable, 100) || '0.00'}`,
      ]);
    }

    for (const [label, value] of totalRows) {
      lines.push(this.labelValue(label, value, width));
    }

    if (isFinalTaxInvoice) {
      lines.push(
        this.labelValue(
          'In words',
          this.formatNepalCurrencyInWords(totals.grandTotal),
          width,
        ),
      );
    }

    if (Object.keys(payment).length > 0) {
      lines.push(divider);
      const paymentRows: Array<[string, unknown]> = [
        ['Payment', payment.method],
        ['Receipt', payment.receiptNumber],
        ['Amount', payment.amount],
        ['Received', payment.receivedAmount],
        ['Change', payment.changeReturn],
        ['Received By', payment.receivedByName],
      ];

      for (const [label, value] of paymentRows) {
        const cleanValue = this.snapshotText(value, 120);
        if (!cleanValue) continue;
        const display =
          ['Amount', 'Received', 'Change'].includes(label)
            ? `Rs. ${cleanValue}`
            : cleanValue;
        lines.push(
          this.labelValue(label, display, width),
        );
      }
    }

    if (reprintReason && !isFinalTaxInvoiceCopy) {
      lines.push(divider);
      lines.push(
        this.labelValue(
          'Copy reason',
          reprintReason,
          width,
        ),
      );
    }

    if (isFinalTaxInvoice) {
      lines.push(divider);
      lines.push(this.centeredText('____________________________', width));
      lines.push(this.centeredText('Authorized Signature', width));
    }

    lines.push(strongDivider);

    if (params.target.presentation.footerText) {
      lines.push(
        this.centeredText(
          params.target.presentation.footerText,
          width,
        ),
      );
    } else if (
      document.documentType ===
      PrintableDocumentType.CUSTOMER_RECEIPT
    ) {
      lines.push(
        this.centeredText(
          'For customer reference only.',
          width,
        ),
      );
    } else if (
      document.documentType ===
      PrintableDocumentType.PROVISIONAL_BILL
    ) {
      lines.push(
        this.centeredText(
          'Estimate bill only.',
          width,
        ),
      );
    }

    return lines.join('\n');
  }

  async enqueuePrintableDocumentJob(params: {
    businessId: string;
    documentId: string;
    createdByUserId?: string | null;
  }) {
    const businessId = this.cleanText(
      params.businessId,
      80,
    );
    const documentId = this.cleanText(
      params.documentId,
      80,
    );

    if (!businessId || !documentId) {
      return {
        status: 'SKIPPED',
        reason: 'DOCUMENT_SOURCE_INVALID',
        message:
          'Printable document dispatch source is incomplete.',
      };
    }

    const document = await this.db().printableDocument.findFirst({
      where: {
        id: documentId,
        businessId,
      },
      include: {
        businessDay: {
          select: {
            outletId: true,
          },
        },
        order: {
          select: {
            businessDay: {
              select: {
                outletId: true,
              },
            },
          },
        },
        taxInvoice: {
          select: {
            businessDay: {
              select: {
                outletId: true,
              },
            },
          },
        },
        printedByUser: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!document) {
      return {
        status: 'SKIPPED',
        reason: 'PRINTABLE_DOCUMENT_NOT_FOUND',
        message:
          'The immutable printable document could not be found.',
      };
    }

    const jobKind = this.resolveDocumentJobKind(
      document.documentType,
    );
    if (!jobKind) {
      return {
        status: 'SKIPPED',
        reason: 'DOCUMENT_TYPE_NOT_SUPPORTED_P2D',
        message:
          'This document type is not part of durable P2D dispatch.',
      };
    }

    const outletId =
      this.cleanText(
        document.businessDay?.outletId ??
          document.order?.businessDay?.outletId ??
          document.taxInvoice?.businessDay?.outletId,
        80,
      );

    if (!outletId) {
      return {
        status: 'SKIPPED',
        reason: 'DOCUMENT_OUTLET_UNRESOLVED',
        message:
          'The document outlet could not be resolved safely. Browser printing remains available.',
      };
    }

    const setting =
      await this.prisma.outletModuleSetting.findUnique({
        where: {
          outletId_moduleKey: {
            outletId,
            moduleKey: PlatformModuleKey.SETTINGS,
          },
        },
        select: {
          businessId: true,
          config: true,
        },
      });

    if (!setting || setting.businessId !== businessId) {
      return {
        status: 'SKIPPED',
        reason: 'PRINTER_SETTINGS_NOT_CONFIGURED',
        message:
          'Printer & Billing is not configured for this outlet.',
      };
    }

    const root = this.record(setting.config);
    const printerBilling = this.record(
      root.printerBilling,
    );
    const activePrinters =
      new Map<string, PrinterSnapshot>();

    for (
      const candidate of Array.isArray(
        printerBilling.printers,
      )
        ? printerBilling.printers
        : []
    ) {
      const printer = this.normalizePrinter(candidate);
      if (printer?.status === 'ACTIVE') {
        activePrinters.set(printer.id, printer);
      }
    }

    const target = this.documentPrinterPolicy({
      documentType: document.documentType,
      printerBilling,
      activePrinters,
    });

    if (!target) {
      const documentLabel =
        document.documentType ===
        PrintableDocumentType.CUSTOMER_RECEIPT
          ? 'Customer receipt'
          : document.documentType ===
              PrintableDocumentType.PROVISIONAL_BILL
            ? 'Estimate bill'
            : 'Final invoice';

      return {
        status: 'SKIPPED',
        reason: 'DOCUMENT_PRINTER_NOT_CONFIGURED',
        message:
          `${documentLabel} does not have an active printer assigned in Settings > Printer & Billing > Documents.`,
      };
    }

    target.outletId = outletId;

    const onlineAgents =
      await this.db().printAgent.findMany({
        where: {
          businessId,
          outletId,
          status: PrintAgentStatus.ACTIVE,
          lastSeenAt: {
            gte: new Date(Date.now() - 90_000),
          },
        },
        select: {
          id: true,
          agentVersion: true,
          discoveredQueues: true,
        },
      });

    if (onlineAgents.length > 0) {
      const compatibleAgents = onlineAgents.filter(
        (agent: any) =>
          this.agentSupportsPrintableDocumentJobs(agent.agentVersion) &&
          this.agentCanReachPrinter(agent, target.printer),
      );

      if (compatibleAgents.length === 0) {
        const modernAgentOnline = onlineAgents.some((agent: any) =>
          this.agentSupportsPrintableDocumentJobs(agent.agentVersion),
        );
        return {
          status: 'SKIPPED',
          reason: modernAgentOnline
            ? 'PRINT_AGENT_PRINTER_UNAVAILABLE'
            : 'PRINT_AGENT_UPGRADE_REQUIRED',
          message: modernAgentOnline
            ? 'No online Print Agent can reach the configured printer queue. Browser printing remains available until the correct queue is discovered.'
            : 'Browser printing remains available until Print Agent 2.4 or newer is online.',
        };
      }
    }

    const payload = {
      version: 1,
      format: 'TEXT',
      encoding: 'UTF8',
      title: document.title,
      content: this.printableDocumentContent({
        document,
        target,
      }),
      printerSnapshot: target.printer,
      fallbackPrinterSnapshot: null,
      autoFallback: false,
      printableDocument: {
        id: document.id,
        documentType: document.documentType,
        documentNumber:
          document.documentNumber ?? null,
        printNumber: document.printNumber,
        contentHash: document.contentHash,
        printedAt: document.printedAt,
      },
      fiscalDocument:
        document.documentType ===
          PrintableDocumentType.FINAL_TAX_INVOICE ||
        document.documentType ===
          PrintableDocumentType.FINAL_TAX_INVOICE_COPY,
      financialValuesIncluded: true,
      financialValuesSource:
        'IMMUTABLE_PRINTABLE_DOCUMENT_SNAPSHOT',
      financialRecalculation: false,
      presentation: target.presentation,
    };

    const payloadHash = this.contentHash(payload);
    const idempotencyKey =
      `PRINTABLE_DOCUMENT:${document.id}:V1`;

    const existing =
      await this.db().printJob.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId,
            idempotencyKey,
          },
        },
      });

    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new ConflictException({
          code: 'PRINTABLE_DOCUMENT_PRINT_IDEMPOTENCY_CONFLICT',
          message:
            'A durable print job already exists for this immutable document with a different payload.',
          documentId: document.id,
        });
      }

      return {
        status: 'REUSED',
        reason: null,
        jobId: existing.id,
        documentId: document.id,
        printerId: existing.printerId,
        printerName: target.printer.name,
        copies: existing.copies,
        jobStatus: existing.status,
        message:
          `Existing durable print job retained for ${target.printer.name}.`,
      };
    }

    const job = await this.db().printJob.create({
      data: {
        businessId,
        outletId,
        printerId: target.printer.id,
        fallbackPrinterId: null,
        actualPrinterId: null,
        jobKind: target.jobKind,
        sourceType: 'PRINTABLE_DOCUMENT',
        sourceId: document.id,
        idempotencyKey,
        payload: payload as Prisma.InputJsonValue,
        payloadHash,
        status: PrintJobStatus.QUEUED,
        copies: target.copies,
        maxAttempts: 3,
        createdByUserId:
          this.cleanText(
            params.createdByUserId,
            80,
          ) || null,
        createdByName:
          this.cleanText(
            document.printedByUser?.name ??
              document.printedByUser?.email,
            120,
          ) || 'Billing document dispatch',
      },
    });

    return {
      status: 'QUEUED',
      reason: null,
      jobId: job.id,
      documentId: document.id,
      printerId: target.printer.id,
      printerName: target.printer.name,
      copies: target.copies,
      jobStatus: job.status,
      message: `Sent to ${target.printer.name}.`,
    };
  }

  async enqueueProductionTicketJobs(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      outletId: string;
      order: ProductionDispatchOrder;
      tickets: ProductionDispatchTicket[];
      note?: string | null;
    },
  ) {
    const businessId = this.cleanText(params.businessId, 80);
    const outletId = this.cleanText(params.outletId, 80);
    const tickets = Array.isArray(params.tickets)
      ? params.tickets
      : [];

    if (!businessId || !outletId || tickets.length === 0) {
      return {
        queued: 0,
        reused: 0,
        skipped: [],
        jobs: [],
      };
    }

    const setting = await tx.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId,
          moduleKey: PlatformModuleKey.SETTINGS,
        },
      },
      select: {
        businessId: true,
        config: true,
      },
    });

    if (!setting || setting.businessId !== businessId) {
      return {
        queued: 0,
        reused: 0,
        skipped: tickets.map((ticket) => ({
          productionTicketId: ticket.id,
          departmentId: ticket.departmentId,
          reason: 'PRINTER_SETTINGS_NOT_CONFIGURED',
        })),
        jobs: [],
      };
    }

    const root =
      setting.config &&
      typeof setting.config === 'object' &&
      !Array.isArray(setting.config)
        ? (setting.config as Record<string, unknown>)
        : {};
    const printerBilling =
      root.printerBilling &&
      typeof root.printerBilling === 'object' &&
      !Array.isArray(root.printerBilling)
        ? (root.printerBilling as Record<string, unknown>)
        : {};

    const printerById = new Map<string, PrinterSnapshot>();
    for (
      const candidate of Array.isArray(printerBilling.printers)
        ? printerBilling.printers
        : []
    ) {
      const printer = this.normalizePrinter(candidate);
      if (printer?.status === 'ACTIVE') {
        printerById.set(printer.id, printer);
      }
    }

    const routeByDepartment = new Map<
      string,
      ProductionPrintRouteSnapshot
    >();
    const printerBillingVersion = Math.trunc(Number(printerBilling.version) || 1);

    if (
      printerBillingVersion >= 2 &&
      Array.isArray(printerBilling.productionRoutes) &&
      Array.isArray(printerBilling.departmentRouteAssignments)
    ) {
      const routeById = new Map<string, ProductionPrintRouteSnapshot>();
      for (const candidate of printerBilling.productionRoutes) {
        const route = this.normalizeProductionPrintRoute(candidate);
        if (route) routeById.set(route.id, route);
      }
      for (const candidate of printerBilling.departmentRouteAssignments) {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
          continue;
        }
        const raw = candidate as Record<string, unknown>;
        const productionDepartmentId = this.cleanText(
          raw.productionDepartmentId,
          80,
        );
        const routeId = this.cleanText(raw.routeId, 80);
        if (!productionDepartmentId || !routeId) continue;
        const route = routeById.get(routeId);
        if (route) routeByDepartment.set(productionDepartmentId, route);
      }
    } else {
      for (
        const candidate of Array.isArray(printerBilling.routing)
          ? printerBilling.routing
          : []
      ) {
        const legacy = this.normalizeLegacyProductionRoute(candidate);
        if (!legacy) continue;
        routeByDepartment.set(legacy.productionDepartmentId, {
          id: legacy.id,
          name: legacy.productionDepartmentId,
          primaryPrinterId: legacy.primaryPrinterId,
          mirrorPrinterIds: [],
          fallbackPrinterId: legacy.fallbackPrinterId,
          copies: legacy.copies,
          autoFallback: legacy.autoFallback,
          enabled: legacy.enabled,
        });
      }
    }

    const queuedJobs: Array<{
      id: string;
      productionTicketId: string;
      jobKind: string;
      printerId: string;
      fallbackPrinterId: string | null;
      copies: number;
      status: string;
      reused: boolean;
    }> = [];
    const skipped: Array<{
      productionTicketId: string;
      departmentId: string;
      reason: string;
    }> = [];

    let queued = 0;
    let reused = 0;

    for (const ticket of tickets) {
      const primaryIdempotencyKey = `PRODUCTION_TICKET:${ticket.id}:V1`;
      const existingPrimary = await (tx as any).printJob.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId,
            idempotencyKey: primaryIdempotencyKey,
          },
        },
      });

      if (existingPrimary) {
        reused += 1;
        queuedJobs.push({
          id: existingPrimary.id,
          productionTicketId: ticket.id,
          jobKind: String(existingPrimary.jobKind),
          printerId: existingPrimary.printerId,
          fallbackPrinterId: existingPrimary.fallbackPrinterId ?? null,
          copies: Number(existingPrimary.copies ?? 1),
          status: String(existingPrimary.status),
          reused: true,
        });

        // A production ticket that already has its durable primary job keeps
        // that original routing snapshot. Later route edits, deactivation, or
        // newly-added mirror destinations must never rewrite or multiply a
        // historical dispatch.
        continue;
      }

      const route = routeByDepartment.get(ticket.departmentId);

      if (
        !route ||
        !route.enabled ||
        !route.primaryPrinterId
      ) {
        skipped.push({
          productionTicketId: ticket.id,
          departmentId: ticket.departmentId,
          reason: 'PRODUCTION_ROUTE_NOT_ENABLED',
        });
        continue;
      }

      const primaryPrinter = printerById.get(
        route.primaryPrinterId,
      );

      if (!primaryPrinter) {
        throw new BadRequestException({
          code: 'PRODUCTION_PRINTER_ROUTE_INVALID',
          message:
            `Enabled printer route for ${ticket.department?.name || ticket.departmentId} does not reference an active printer.`,
          productionDepartmentId: ticket.departmentId,
          primaryPrinterId: route.primaryPrinterId,
        });
      }

      const fallbackPrinter =
        route.autoFallback && route.fallbackPrinterId
          ? printerById.get(route.fallbackPrinterId) ?? null
          : null;

      const ticketType =
        this.cleanText(ticket.ticketType, 10).toUpperCase() ===
        'BOT'
          ? 'BOT'
          : 'KOT';
      const jobKind =
        ticketType === 'BOT'
          ? PrintJobKind.BOT
          : PrintJobKind.KOT;

      if (!this.printerSupportsJobKind(primaryPrinter, jobKind)) {
        throw new BadRequestException({
          code: 'PRODUCTION_PRINTER_ROLE_MISMATCH',
          message:
            `Primary printer ${primaryPrinter.name} does not have a compatible ${ticketType} / production role.`,
          productionDepartmentId: ticket.departmentId,
          printerId: primaryPrinter.id,
        });
      }
      if (
        fallbackPrinter &&
        !this.printerSupportsJobKind(fallbackPrinter, jobKind)
      ) {
        throw new BadRequestException({
          code: 'PRODUCTION_FALLBACK_PRINTER_ROLE_MISMATCH',
          message:
            `Fallback printer ${fallbackPrinter.name} does not have a compatible ${ticketType} / production role.`,
          productionDepartmentId: ticket.departmentId,
          printerId: fallbackPrinter.id,
        });
      }

      const buildPayload = (
        printerSnapshot: PrinterSnapshot,
        fallbackPrinterSnapshot: PrinterSnapshot | null,
      ) => ({
        version: 1,
        format: 'TEXT',
        encoding: 'UTF8',
        title: `${ticketType}-${ticket.ticketNumber}`,
        content: this.productionTicketContent({
          order: params.order,
          ticket,
          note: params.note,
        }),
        printerSnapshot,
        fallbackPrinterSnapshot,
        autoFallback: Boolean(fallbackPrinterSnapshot),
        productionTicket: {
          id: ticket.id,
          ticketType,
          ticketNumber: ticket.ticketNumber,
          departmentId: ticket.departmentId,
          departmentName:
            this.cleanText(ticket.department?.name, 100) ||
            null,
          orderId: ticket.orderId,
          orderNumber: params.order.orderNumber,
          businessDayId: ticket.businessDayId ?? null,
        },
        fiscalDocument: false,
        financialValuesIncluded: false,
      });

      const primaryPayload = buildPayload(primaryPrinter, fallbackPrinter);
      const primaryPayloadHash = this.contentHash(primaryPayload);

      const primaryJob = await (tx as any).printJob.create({
        data: {
          businessId,
          outletId,
          printerId: primaryPrinter.id,
          fallbackPrinterId: fallbackPrinter?.id ?? null,
          actualPrinterId: null,
          jobKind,
          sourceType: 'PRODUCTION_TICKET',
          sourceId: ticket.id,
          idempotencyKey: primaryIdempotencyKey,
          payload: primaryPayload as Prisma.InputJsonValue,
          payloadHash: primaryPayloadHash,
          status: PrintJobStatus.QUEUED,
          copies: route.copies,
          maxAttempts: 3,
          createdByUserId: null,
          createdByName: 'POS production dispatch',
        },
      });

      queued += 1;
      queuedJobs.push({
        id: primaryJob.id,
        productionTicketId: ticket.id,
        jobKind: String(primaryJob.jobKind),
        printerId: primaryJob.printerId,
        fallbackPrinterId: primaryJob.fallbackPrinterId ?? null,
        copies: Number(primaryJob.copies ?? 1),
        status: String(primaryJob.status),
        reused: false,
      });

      // Do not dispatch a second physical copy to the primary printer, or
      // to a printer already reserved as the automatic fallback destination.
      // The configured copies count controls intentional multiple copies.
      const mirrorIds = Array.from(new Set(route.mirrorPrinterIds)).filter(
        (printerId) =>
          printerId !== primaryPrinter.id &&
          (!route.autoFallback || printerId !== fallbackPrinter?.id),
      );
      for (const mirrorPrinterId of mirrorIds) {
        const mirrorPrinter = printerById.get(mirrorPrinterId);
        if (!mirrorPrinter) {
          throw new BadRequestException({
            code: 'PRODUCTION_MIRROR_PRINTER_ROUTE_INVALID',
            message:
              `Also-print-to destination on ${route.name} does not reference an active printer.`,
            productionDepartmentId: ticket.departmentId,
            routeId: route.id,
            mirrorPrinterId,
          });
        }
        if (!this.printerSupportsJobKind(mirrorPrinter, jobKind)) {
          throw new BadRequestException({
            code: 'PRODUCTION_MIRROR_PRINTER_ROLE_MISMATCH',
            message:
              `Also-print-to printer ${mirrorPrinter.name} does not have a compatible ${ticketType} / production role.`,
            productionDepartmentId: ticket.departmentId,
            routeId: route.id,
            mirrorPrinterId,
          });
        }

        const mirrorPayload = buildPayload(mirrorPrinter, null);
        const mirrorPayloadHash = this.contentHash(mirrorPayload);
        const mirrorIdempotencyKey =
          `PRODUCTION_TICKET:${ticket.id}:MIRROR:${mirrorPrinter.id}:V1`;

        const existingMirror = await (tx as any).printJob.findUnique({
          where: {
            businessId_idempotencyKey: {
              businessId,
              idempotencyKey: mirrorIdempotencyKey,
            },
          },
        });

        if (existingMirror) {
          if (existingMirror.payloadHash !== mirrorPayloadHash) {
            throw new ConflictException({
              code: 'PRODUCTION_MIRROR_PRINT_IDEMPOTENCY_CONFLICT',
              message:
                'A durable mirror print job already exists for this production ticket with a different payload.',
              productionTicketId: ticket.id,
              printerId: mirrorPrinter.id,
            });
          }
          reused += 1;
          queuedJobs.push({
            id: existingMirror.id,
            productionTicketId: ticket.id,
            jobKind: String(existingMirror.jobKind),
            printerId: existingMirror.printerId,
            fallbackPrinterId: existingMirror.fallbackPrinterId ?? null,
            copies: Number(existingMirror.copies ?? 1),
            status: String(existingMirror.status),
            reused: true,
          });
          continue;
        }

        const mirrorJob = await (tx as any).printJob.create({
          data: {
            businessId,
            outletId,
            printerId: mirrorPrinter.id,
            fallbackPrinterId: null,
            actualPrinterId: null,
            jobKind,
            sourceType: 'PRODUCTION_TICKET',
            sourceId: ticket.id,
            idempotencyKey: mirrorIdempotencyKey,
            payload: mirrorPayload as Prisma.InputJsonValue,
            payloadHash: mirrorPayloadHash,
            status: PrintJobStatus.QUEUED,
            copies: route.copies,
            maxAttempts: 3,
            createdByUserId: null,
            createdByName: 'POS production mirror dispatch',
          },
        });

        queued += 1;
        queuedJobs.push({
          id: mirrorJob.id,
          productionTicketId: ticket.id,
          jobKind: String(mirrorJob.jobKind),
          printerId: mirrorJob.printerId,
          fallbackPrinterId: null,
          copies: Number(mirrorJob.copies ?? 1),
          status: String(mirrorJob.status),
          reused: false,
        });
      }
    }

    return {
      queued,
      reused,
      skipped,
      jobs: queuedJobs,
    };
  }

  async getOverview(user?: AuthUserContext, outletId?: string) {
    const businessId = this.requireBusinessId(user);
    const outlet = await this.resolveOutlet(businessId, outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      outlet.id,
      'settings.printer.view',
    );
    const db = this.db();
    await this.expireUnsafeLeases(businessId, outlet.id);

    const [agents, groupedStatuses] = await Promise.all([
      db.printAgent.findMany({
        where: {
          businessId,
          outletId: outlet.id,
        },
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      }),
      db.printJob.groupBy({
        by: ['status'],
        where: {
          businessId,
          outletId: outlet.id,
        },
        _count: { _all: true },
      }),
    ]);

    const counts: Record<string, number> = {};
    for (const row of groupedStatuses) {
      counts[String(row.status)] = Number(row._count?._all ?? 0);
    }

    return {
      outlet: {
        id: outlet.id,
        name: outlet.name,
        code: outlet.code,
      },
      agents: agents.map((agent: any) => this.publicAgent(agent)),
      queue: {
        queued: counts.QUEUED ?? 0,
        claimed: counts.CLAIMED ?? 0,
        printing: counts.PRINTING ?? 0,
        retryPending: counts.RETRY_PENDING ?? 0,
        printed: counts.PRINTED ?? 0,
        failed: counts.FAILED ?? 0,
        ambiguous: counts.AMBIGUOUS ?? 0,
        cancelled: counts.CANCELLED ?? 0,
      },
      safety: {
        automaticRetryAfterPrintingStarted: false,
        ambiguousResultRequiresManualDecision: true,
        agentSecretStoredPlaintext: false,
        fiscalCalculationMutation: false,
        productionTicketMutation: false,
      },
    };
  }

  async getJobs(
    user: AuthUserContext | undefined,
    outletId?: string,
    status?: string,
    limitValue?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const outlet = await this.resolveOutlet(businessId, outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      outlet.id,
      'settings.printer.view',
    );
    await this.expireUnsafeLeases(businessId, outlet.id);
    const cleanStatus = this.cleanText(status, 40).toUpperCase();
    const allowedStatuses = new Set(Object.values(PrintJobStatus));

    if (cleanStatus && !allowedStatuses.has(cleanStatus as PrintJobStatus)) {
      throw new BadRequestException('Unsupported print job status.');
    }

    const limit = Math.max(
      1,
      Math.min(100, Math.trunc(Number(limitValue) || 50)),
    );

    return this.db().printJob.findMany({
      where: {
        businessId,
        outletId: outlet.id,
        ...(cleanStatus
          ? { status: cleanStatus as PrintJobStatus }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        printerId: true,
        fallbackPrinterId: true,
        actualPrinterId: true,
        jobKind: true,
        sourceType: true,
        sourceId: true,
        idempotencyKey: true,
        payloadHash: true,
        status: true,
        copies: true,
        attemptCount: true,
        maxAttempts: true,
        claimedByAgentId: true,
        claimedAt: true,
        claimExpiresAt: true,
        printingStartedAt: true,
        printedAt: true,
        failedAt: true,
        ambiguousAt: true,
        cancelledAt: true,
        lastErrorCode: true,
        lastErrorMessage: true,
        nextAttemptAt: true,
        createdByName: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async createAgent(user: AuthUserContext | undefined, dto: CreatePrintAgentDto) {
    const businessId = this.requireBusinessId(user);
    const outlet = await this.resolveOutlet(businessId, dto.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      outlet.id,
      'settings.printer.manage',
    );
    const name = this.cleanText(dto.name, 100);
    const identity = this.userIdentity(user);

    if (!name) {
      throw new BadRequestException('Print Agent name is required.');
    }

    const duplicate = await this.db().printAgent.findFirst({
      where: {
        businessId,
        outletId: outlet.id,
        name: {
          equals: name,
          mode: 'insensitive',
        },
      },
    });

    if (duplicate) {
      throw new ConflictException(
        'A Print Agent with this name already exists in the outlet.',
      );
    }

    const enrollmentSecret = `pagent_${randomBytes(32).toString('base64url')}`;
    const agent = await this.db().printAgent.create({
      data: {
        businessId,
        outletId: outlet.id,
        name,
        secretHash: this.secretHash(enrollmentSecret),
        status: PrintAgentStatus.ACTIVE,
        createdByUserId: identity.userId,
        createdByName: identity.userName,
      },
    });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_AGENT_CREATED,
      entityType: 'PrintAgent',
      entityId: agent.id,
      description: 'Outlet Print Agent created.',
      metadata: {
        outletId: outlet.id,
        outletName: outlet.name,
        agentName: name,
        reason: this.cleanText(dto.reason, 500) || null,
      },
    });

    return {
      agent: this.publicAgent(agent),
      enrollmentSecret,
      secretVisibility: 'ONE_TIME_ONLY',
      message:
        'Print Agent created. Store the enrollment secret in the local agent configuration now; it cannot be recovered later.',
    };
  }

  async updateAgent(
    user: AuthUserContext | undefined,
    agentId: string,
    dto: UpdatePrintAgentDto,
    selectedOutletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const id = this.cleanText(agentId, 80);
    const name = this.cleanText(dto.name, 100);
    const reason = this.cleanText(dto.reason, 500);

    if (!name) {
      throw new BadRequestException('Print Agent name is required.');
    }
    if (!reason) {
      throw new BadRequestException(
        'A change reason is required to rename a Print Agent.',
      );
    }

    const existing = await this.db().printAgent.findFirst({
      where: { id, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Print Agent not found.');
    }
    this.assertSelectedOutlet(selectedOutletId, existing.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      existing.outletId,
      'settings.printer.manage',
    );

    const duplicate = await this.db().printAgent.findFirst({
      where: {
        businessId,
        outletId: existing.outletId,
        id: { not: id },
        name: {
          equals: name,
          mode: 'insensitive',
        },
      },
    });

    if (duplicate) {
      throw new ConflictException(
        'A Print Agent with this name already exists in the outlet.',
      );
    }

    if (existing.name === name) {
      return {
        agent: this.publicAgent(existing),
        message: 'No Print Agent name change detected.',
      };
    }

    const updated = await this.db().printAgent.update({
      where: { id },
      data: { name },
    });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_AGENT_UPDATED,
      entityType: 'PrintAgent',
      entityId: id,
      description: 'Print Agent name updated.',
      metadata: {
        outletId: existing.outletId,
        previousName: existing.name,
        nextName: name,
        reason,
      },
    });

    return {
      agent: this.publicAgent(updated),
      message: 'Print Agent updated.',
    };
  }

  async deleteAgent(
    user: AuthUserContext | undefined,
    agentId: string,
    dto: PrintAgentActionDto,
    selectedOutletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const id = this.cleanText(agentId, 80);
    const reason = this.cleanText(dto.reason, 500);

    if (!reason) {
      throw new BadRequestException(
        'A reason is required to delete an unused Print Agent.',
      );
    }

    const existing = await this.db().printAgent.findFirst({
      where: { id, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Print Agent not found.');
    }
    this.assertSelectedOutlet(selectedOutletId, existing.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      existing.outletId,
      'settings.printer.manage',
    );

    const historicalJobReferences = await this.db().printJob.count({
      where: {
        businessId,
        claimedByAgentId: id,
      },
    });

    if (
      existing.lastSeenAt ||
      existing.lastClaimedAt ||
      historicalJobReferences > 0
    ) {
      throw new ConflictException({
        code: 'PRINT_AGENT_DELETE_BLOCKED_USED',
        message:
          'This Print Agent has operational history and cannot be deleted. Disable it instead so print and audit history remain intact.',
      });
    }

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_AGENT_DELETED,
      entityType: 'PrintAgent',
      entityId: id,
      description: 'Unused Print Agent deleted.',
      metadata: {
        outletId: existing.outletId,
        agentName: existing.name,
        reason,
        hadHeartbeat: false,
        historicalJobReferences: 0,
      },
    });

    await this.db().printAgent.delete({
      where: { id },
    });

    return {
      deleted: true,
      id,
      message: 'Unused Print Agent deleted.',
    };
  }

  async rotateAgentSecret(
    user: AuthUserContext | undefined,
    agentId: string,
    dto: PrintAgentActionDto,
    selectedOutletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const id = this.cleanText(agentId, 80);
    const reason = this.cleanText(dto.reason, 500);

    const existing = await this.db().printAgent.findFirst({
      where: { id, businessId },
    });
    if (!existing) throw new NotFoundException('Print Agent not found.');
    this.assertSelectedOutlet(selectedOutletId, existing.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      existing.outletId,
      'settings.printer.manage',
    );

    const enrollmentSecret = `pagent_${randomBytes(32).toString('base64url')}`;
    const agent = await this.db().printAgent.update({
      where: { id },
      data: {
        secretHash: this.secretHash(enrollmentSecret),
      },
    });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_AGENT_SECRET_ROTATED,
      entityType: 'PrintAgent',
      entityId: id,
      description: 'Print Agent secret rotated.',
      metadata: { reason },
    });

    return {
      agent: this.publicAgent(agent),
      enrollmentSecret,
      secretVisibility: 'ONE_TIME_ONLY',
    };
  }

  async setAgentEnabled(
    user: AuthUserContext | undefined,
    agentId: string,
    enabled: boolean,
    dto: PrintAgentActionDto,
    selectedOutletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const id = this.cleanText(agentId, 80);
    const reason = this.cleanText(dto.reason, 500);

    const existing = await this.db().printAgent.findFirst({
      where: { id, businessId },
    });
    if (!existing) throw new NotFoundException('Print Agent not found.');
    this.assertSelectedOutlet(selectedOutletId, existing.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      existing.outletId,
      'settings.printer.manage',
    );

    const status = enabled
      ? PrintAgentStatus.ACTIVE
      : PrintAgentStatus.DISABLED;
    const agent = await this.db().printAgent.update({
      where: { id },
      data: { status },
    });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: enabled
        ? AuditAction.PRINT_AGENT_ENABLED
        : AuditAction.PRINT_AGENT_DISABLED,
      entityType: 'PrintAgent',
      entityId: id,
      description: enabled
        ? 'Print Agent enabled.'
        : 'Print Agent disabled.',
      metadata: { reason },
    });

    return { agent: this.publicAgent(agent) };
  }

  async createDiagnosticJob(
    user: AuthUserContext | undefined,
    dto: CreateDiagnosticPrintJobDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const outlet = await this.resolveOutlet(businessId, dto.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      outlet.id,
      'settings.printer.manage',
    );
    const createdAt = new Date();

    const printer: PrinterSnapshot = {
      id: `diagnostic:${outlet.id}`,
      name: 'Software diagnostic transport',
      code: 'DIAGNOSTIC',
      connectionType: 'DIAGNOSTIC_FILE',
      windowsQueueName: null,
      networkHost: null,
      networkPort: null,
      paperProfile: 'A4',
      roles: [],
      autoCut: false,
      cashDrawer: false,
      buzzer: false,
      status: 'ACTIVE',
    };

    const payload = {
      version: 1,
      format: 'TEXT',
      encoding: 'UTF8',
      title: 'SOFTWARE PRINT DIAGNOSTIC',
      content: [
        'SOFTWARE PRINT DIAGNOSTIC',
        'NO PHYSICAL PRINTER OUTPUT',
        '--------------------------------',
        `Outlet: ${outlet.name}`,
        `Outlet code: ${outlet.code}`,
        '',
        'Durable queue: TEST',
        'Print Agent authentication: REQUIRED',
        'Local artifact transport: REQUIRED',
        '',
        `Generated: ${createdAt.toISOString()}`,
      ].join('\n'),
      printerSnapshot: printer,
      note: this.cleanText(dto.note, 500) || null,
      diagnosticOnly: true,
      physicalOutputExpected: false,
    };

    const payloadHash = this.contentHash(payload);
    const idempotencyKey =
      `DIAGNOSTIC:${outlet.id}:${randomUUID()}`;

    const job = await this.db().printJob.create({
      data: {
        businessId,
        outletId: outlet.id,
        printerId: printer.id,
        fallbackPrinterId: null,
        actualPrinterId: null,
        jobKind: PrintJobKind.TEST,
        sourceType: 'DIAGNOSTIC',
        sourceId: null,
        idempotencyKey,
        payload: payload as Prisma.InputJsonValue,
        payloadHash,
        status: PrintJobStatus.QUEUED,
        copies: 1,
        maxAttempts: 3,
        createdByUserId: identity.userId,
        createdByName: identity.userName,
      },
    });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_TEST_JOB_QUEUED,
      entityType: 'PrintJob',
      entityId: job.id,
      description: 'Software-only print transport diagnostic queued.',
      metadata: {
        outletId: outlet.id,
        printerId: printer.id,
        payloadHash,
        physicalOutputExpected: false,
      },
    });

    return {
      job,
      diagnostic: true,
      physicalOutputExpected: false,
      message:
        'Diagnostic job queued. The Print Agent will write a local artifact; no physical printer output is expected.',
    };
  }

  async createTestJob(
    user: AuthUserContext | undefined,
    dto: CreateTestPrintJobDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const outlet = await this.resolveOutlet(businessId, dto.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      outlet.id,
      'settings.printer.manage',
    );
    const printer = await this.readPrinterSnapshot(
      businessId,
      outlet.id,
      this.cleanText(dto.printerId, 80),
    );

    const createdAt = new Date();
    const payload = {
      version: 1,
      format: 'TEXT',
      encoding: 'UTF8',
      title: 'PRINTER TEST',
      content: [
        'PRINTER TEST',
        '--------------------------------',
        `Outlet: ${outlet.name}`,
        `Printer: ${printer.name}`,
        `Code: ${printer.code}`,
        `Connection: ${printer.connectionType}`,
        `Paper: ${printer.paperProfile}`,
        '',
        'Configuration authority: PASS',
        'Queue authority: PASS',
        '',
        `Generated: ${createdAt.toISOString()}`,
      ].join('\n'),
      printerSnapshot: printer,
      note: this.cleanText(dto.note, 500) || null,
    };
    const payloadHash = this.contentHash(payload);
    const idempotencyKey = `TEST:${outlet.id}:${printer.id}:${randomUUID()}`;

    const job = await this.db().printJob.create({
      data: {
        businessId,
        outletId: outlet.id,
        printerId: printer.id,
        fallbackPrinterId: null,
        actualPrinterId: null,
        jobKind: PrintJobKind.TEST,
        sourceType: 'TEST',
        sourceId: null,
        idempotencyKey,
        payload: payload as Prisma.InputJsonValue,
        payloadHash,
        status: PrintJobStatus.QUEUED,
        copies: 1,
        maxAttempts: 1,
        createdByUserId: identity.userId,
        createdByName: identity.userName,
      },
    });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_TEST_JOB_QUEUED,
      entityType: 'PrintJob',
      entityId: job.id,
      description: 'Diagnostic printer test job queued.',
      metadata: {
        outletId: outlet.id,
        printerId: printer.id,
        printerName: printer.name,
        payloadHash,
      },
    });

    return {
      job,
      message:
        'Test job queued. It will print after an active outlet Print Agent claims it.',
    };
  }

  private async expireUnsafeLeases(businessId: string, outletId: string) {
    const now = new Date();
    const db = this.db();

    const expiredClaims = await db.printJob.findMany({
      where: {
        businessId,
        outletId,
        status: PrintJobStatus.CLAIMED,
        claimExpiresAt: { lt: now },
      },
      select: {
        id: true,
        attemptCount: true,
        maxAttempts: true,
      },
      take: 200,
    });

    for (const job of expiredClaims) {
      const exhausted =
        Number(job.attemptCount ?? 0) >= Number(job.maxAttempts ?? 3);

      await db.printJob.updateMany({
        where: {
          id: job.id,
          businessId,
          outletId,
          status: PrintJobStatus.CLAIMED,
          claimExpiresAt: { lt: now },
        },
        data: exhausted
          ? {
              status: PrintJobStatus.FAILED,
              claimedByAgentId: null,
              claimToken: null,
              claimExpiresAt: null,
              nextAttemptAt: null,
              failedAt: now,
              lastErrorCode: 'CLAIM_LEASE_ATTEMPTS_EXHAUSTED',
              lastErrorMessage:
                'Agent claim expired before physical printing started and the configured attempt limit was exhausted.',
            }
          : {
              status: PrintJobStatus.RETRY_PENDING,
              claimedByAgentId: null,
              claimToken: null,
              claimExpiresAt: null,
              nextAttemptAt: now,
              lastErrorCode: 'CLAIM_LEASE_EXPIRED',
              lastErrorMessage:
                'Agent claim expired before physical printing started. Safe retry allowed.',
            },
      });
    }

    await db.printJob.updateMany({
      where: {
        businessId,
        outletId,
        status: PrintJobStatus.PRINTING,
        claimExpiresAt: { lt: now },
      },
      data: {
        status: PrintJobStatus.AMBIGUOUS,
        claimToken: null,
        claimExpiresAt: null,
        ambiguousAt: now,
        lastErrorCode: 'PRINT_ACK_LOST',
        lastErrorMessage:
          'Print acknowledgement was lost after physical printing started. Automatic retry blocked to prevent duplicates.',
      },
    });
  }

  async heartbeat(
    agentId: string | undefined,
    agentSecret: string | undefined,
    dto: PrintAgentHeartbeatDto,
  ) {
    const agent = await this.authenticateAgent(agentId, agentSecret);
    const discoveredQueues = Array.from(
      new Set(
        (Array.isArray(dto.discoveredQueues) ? dto.discoveredQueues : [])
          .map((queue) => this.cleanText(queue, 180))
          .filter(Boolean),
      ),
    ).slice(0, 100);

    const updated = await this.db().printAgent.update({
      where: { id: agent.id },
      data: {
        agentVersion: this.cleanText(dto.agentVersion, 80) || null,
        machineName: this.cleanText(dto.machineName, 160) || null,
        discoveredQueues,
        lastSeenAt: new Date(),
      },
    });

    return {
      agent: this.publicAgent(updated),
      serverTime: new Date().toISOString(),
    };
  }

  async claimJobs(
    agentId: string | undefined,
    agentSecret: string | undefined,
    dto: ClaimPrintJobsDto,
  ) {
    const agent = await this.authenticateAgent(agentId, agentSecret);
    await this.expireUnsafeLeases(agent.businessId, agent.outletId);

    const db = this.db();
    const now = new Date();
    const limit = Math.max(1, Math.min(10, dto.limit ?? 3));

    const candidates = await db.printJob.findMany({
      where: {
        businessId: agent.businessId,
        outletId: agent.outletId,
        status: {
          in: [
            PrintJobStatus.QUEUED,
            PrintJobStatus.RETRY_PENDING,
          ],
        },
        OR: [
          { nextAttemptAt: null },
          { nextAttemptAt: { lte: now } },
        ],
      },
      orderBy: [
        { nextAttemptAt: 'asc' },
        { createdAt: 'asc' },
      ],
      take: Math.max(limit * 10, 50),
    });

    const claimed: any[] = [];

    for (const candidate of candidates) {
      if (claimed.length >= limit) break;
      if (
        Number(candidate.attemptCount ?? 0) >= Number(candidate.maxAttempts ?? 3) ||
        !this.agentCanProcessJob(agent, candidate)
      ) {
        continue;
      }

      const claimToken = randomBytes(24).toString('hex');
      const claimExpiresAt = new Date(Date.now() + 60_000);

      const result = await db.printJob.updateMany({
        where: {
          id: candidate.id,
          businessId: agent.businessId,
          outletId: agent.outletId,
          status: {
            in: [
              PrintJobStatus.QUEUED,
              PrintJobStatus.RETRY_PENDING,
            ],
          },
          attemptCount: Number(candidate.attemptCount ?? 0),
          OR: [
            { nextAttemptAt: null },
            { nextAttemptAt: { lte: now } },
          ],
        },
        data: {
          status: PrintJobStatus.CLAIMED,
          claimedByAgentId: agent.id,
          claimToken,
          claimExpiresAt,
          claimedAt: now,
          attemptCount: { increment: 1 },
          lastErrorCode: null,
          lastErrorMessage: null,
        },
      });

      if (Number(result.count ?? 0) !== 1) continue;

      const job = await db.printJob.findUnique({
        where: { id: candidate.id },
      });
      if (job) claimed.push(job);
    }

    await db.printAgent.update({
      where: { id: agent.id },
      data: {
        lastSeenAt: now,
        lastClaimedAt: claimed.length > 0 ? now : agent.lastClaimedAt,
      },
    });

    return {
      jobs: claimed,
      claimLeaseSeconds: 60,
      safety: {
        claimedLeaseExpiryCanRetry: true,
        printingLeaseExpiryBecomesAmbiguous: true,
      },
    };
  }

  private async requireClaimedJob(
    agent: any,
    jobId: string,
    claimToken: string,
    allowedStatuses: PrintJobStatus[],
  ) {
    const id = this.cleanText(jobId, 80);
    const token = this.cleanText(claimToken, 120);

    const job = await this.db().printJob.findFirst({
      where: {
        id,
        businessId: agent.businessId,
        outletId: agent.outletId,
      },
    });

    if (!job) throw new NotFoundException('Print job not found.');
    if (!allowedStatuses.includes(job.status)) {
      throw new ConflictException(
        `Print job is ${job.status}; this transition is not allowed.`,
      );
    }
    if (
      job.claimedByAgentId !== agent.id ||
      !token ||
      job.claimToken !== token
    ) {
      throw new UnauthorizedException('Print job claim is not owned by this agent.');
    }

    return job;
  }

  private async transitionClaimedJob(
    db: any,
    agent: any,
    job: any,
    claimToken: string,
    expectedStatuses: PrintJobStatus[],
    data: Record<string, unknown>,
  ) {
    const token = this.cleanText(claimToken, 120);
    const result = await db.printJob.updateMany({
      where: {
        id: job.id,
        businessId: agent.businessId,
        outletId: agent.outletId,
        status: { in: expectedStatuses },
        claimedByAgentId: agent.id,
        claimToken: token,
      },
      data,
    });

    if (Number(result.count ?? 0) !== 1) {
      throw new ConflictException({
        code: 'PRINT_JOB_TRANSITION_RACE',
        message:
          'The print job state changed before this acknowledgement was applied. Refresh runtime state before taking another action.',
        jobId: job.id,
      });
    }

    return db.printJob.findUnique({ where: { id: job.id } });
  }

  async markPrinting(
    agentId: string | undefined,
    agentSecret: string | undefined,
    jobId: string,
    dto: PrintJobClaimDto,
  ) {
    const agent = await this.authenticateAgent(agentId, agentSecret);
    const job = await this.requireClaimedJob(
      agent,
      jobId,
      dto.claimToken,
      [PrintJobStatus.CLAIMED],
    );

    const updated = await this.transitionClaimedJob(
      this.db(),
      agent,
      job,
      dto.claimToken,
      [PrintJobStatus.CLAIMED],
      {
        status: PrintJobStatus.PRINTING,
        printingStartedAt: new Date(),
        claimExpiresAt: new Date(Date.now() + 120_000),
      },
    );

    return {
      job: updated,
      warning:
        'After PRINTING begins, an unacknowledged lease expiry becomes AMBIGUOUS and will not auto-retry.',
    };
  }

  async completeJob(
    agentId: string | undefined,
    agentSecret: string | undefined,
    jobId: string,
    dto: CompletePrintJobDto,
  ) {
    const agent = await this.authenticateAgent(agentId, agentSecret);
    const job = await this.requireClaimedJob(
      agent,
      jobId,
      dto.claimToken,
      [PrintJobStatus.PRINTING],
    );

    const printedAt = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await this.transitionClaimedJob(
        tx as any,
        agent,
        job,
        dto.claimToken,
        [PrintJobStatus.PRINTING],
        {
          status: PrintJobStatus.PRINTED,
          actualPrinterId:
            this.cleanText(dto.actualPrinterId, 80) || job.printerId,
          printedAt,
          claimToken: null,
          claimExpiresAt: null,
          lastErrorCode: null,
          lastErrorMessage: this.cleanText(dto.resultNote, 500) || null,
        },
      );

      let productionTicketMarkedPrinted = false;

      if (
        (job.jobKind === PrintJobKind.KOT ||
          job.jobKind === PrintJobKind.BOT) &&
        job.sourceType === 'PRODUCTION_TICKET' &&
        job.sourceId
      ) {
        const ticketUpdate =
          await (tx as any).productionTicket.updateMany({
            where: {
              id: job.sourceId,
              businessId: job.businessId,
              printedAt: null,
            },
            data: { printedAt },
          });

        productionTicketMarkedPrinted = Number(ticketUpdate.count ?? 0) > 0;
      }

      return { job: updated, productionTicketMarkedPrinted };
    });

    return result;
  }

  private isFiscalControlledPrintJob(jobKind: PrintJobKind) {
    switch (jobKind) {
      case PrintJobKind.FINAL_INVOICE:
      case PrintJobKind.FINAL_INVOICE_COPY:
      case PrintJobKind.CREDIT_NOTE:
      case PrintJobKind.SALES_RETURN:
        return true;
      default:
        return false;
    }
  }

  async failJob(
    agentId: string | undefined,
    agentSecret: string | undefined,
    jobId: string,
    dto: FailPrintJobDto,
  ) {
    const agent = await this.authenticateAgent(agentId, agentSecret);
    const job = await this.requireClaimedJob(
      agent,
      jobId,
      dto.claimToken,
      [PrintJobStatus.CLAIMED, PrintJobStatus.PRINTING],
    );

    const now = new Date();
    const errorCode = this.cleanText(dto.errorCode, 80) || null;
    const errorMessage = this.cleanText(dto.errorMessage, 1000);

    if (job.status === PrintJobStatus.PRINTING || job.printingStartedAt) {
      const updated = await this.transitionClaimedJob(
        this.db(),
        agent,
        job,
        dto.claimToken,
        [job.status],
        {
          status: PrintJobStatus.AMBIGUOUS,
          ambiguousAt: now,
          claimToken: null,
          claimExpiresAt: null,
          lastErrorCode:
            errorCode ||
            (this.isFiscalControlledPrintJob(job.jobKind)
              ? 'FISCAL_PHYSICAL_PRINT_RESULT_AMBIGUOUS'
              : 'PHYSICAL_PRINT_RESULT_AMBIGUOUS'),
          lastErrorMessage:
            errorMessage ||
            'Physical printing had already started; automatic retry was blocked because duplicate output cannot be ruled out.',
        },
      );
      return {
        job: updated,
        automaticRetry: false,
        reconciliationRequired: true,
      };
    }

    if (dto.disposition === 'AMBIGUOUS') {
      const updated = await this.transitionClaimedJob(
        this.db(),
        agent,
        job,
        dto.claimToken,
        [PrintJobStatus.CLAIMED],
        {
          status: PrintJobStatus.AMBIGUOUS,
          ambiguousAt: now,
          claimToken: null,
          claimExpiresAt: null,
          lastErrorCode: errorCode || 'AMBIGUOUS_PRINT_RESULT',
          lastErrorMessage: errorMessage,
        },
      );
      return { job: updated, automaticRetry: false };
    }

    if (
      dto.disposition === 'PERMANENT' ||
      Number(job.attemptCount ?? 0) >= Number(job.maxAttempts ?? 3)
    ) {
      const updated = await this.transitionClaimedJob(
        this.db(),
        agent,
        job,
        dto.claimToken,
        [PrintJobStatus.CLAIMED],
        {
          status: PrintJobStatus.FAILED,
          failedAt: now,
          claimToken: null,
          claimExpiresAt: null,
          lastErrorCode: errorCode || 'PRINT_FAILED',
          lastErrorMessage: errorMessage,
        },
      );
      return { job: updated, automaticRetry: false };
    }

    const backoffSeconds = Math.min(
      60,
      5 * Math.pow(2, Math.max(0, Number(job.attemptCount ?? 1) - 1)),
    );

    const updated = await this.transitionClaimedJob(
      this.db(),
      agent,
      job,
      dto.claimToken,
      [PrintJobStatus.CLAIMED],
      {
        status: PrintJobStatus.RETRY_PENDING,
        claimedByAgentId: null,
        claimToken: null,
        claimExpiresAt: null,
        nextAttemptAt: new Date(Date.now() + backoffSeconds * 1000),
        lastErrorCode: errorCode || 'SAFE_RETRY_REQUESTED',
        lastErrorMessage: errorMessage,
      },
    );

    return {
      job: updated,
      automaticRetry: true,
      retryAfterSeconds: backoffSeconds,
    };
  }

  async retryJob(
    user: AuthUserContext | undefined,
    jobId: string,
    dto: PrintJobAdminActionDto,
    selectedOutletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const id = this.cleanText(jobId, 80);
    const reason = this.cleanText(dto.reason, 500);

    const job = await this.db().printJob.findFirst({
      where: { id, businessId },
    });
    if (!job) throw new NotFoundException('Print job not found.');
    this.assertSelectedOutlet(selectedOutletId, job.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      job.outletId,
      'settings.printer.manage',
    );
    if (
      ![PrintJobStatus.FAILED, PrintJobStatus.AMBIGUOUS].includes(job.status)
    ) {
      throw new ConflictException(
        'Only FAILED or AMBIGUOUS jobs can be manually retried.',
      );
    }

    if (
      this.isFiscalControlledPrintJob(job.jobKind) &&
      (job.status === PrintJobStatus.AMBIGUOUS || Boolean(job.printingStartedAt))
    ) {
      throw new ConflictException({
        code: 'FISCAL_PRINT_RETRY_REQUIRES_CONTROLLED_REPRINT',
        message:
          'This fiscal document entered or may have entered physical printing. Retrying the same durable print job is blocked to prevent an unaudited duplicate. Reconcile the physical output first, then use the Billing-controlled Copy of Original or correction-document reprint workflow.',
        jobId: job.id,
        jobKind: job.jobKind,
        previousStatus: job.status,
        printingStartedAt: job.printingStartedAt,
      });
    }

    const retryResult = await this.db().printJob.updateMany({
      where: {
        id,
        businessId,
        outletId: job.outletId,
        status: job.status,
      },
      data: {
        status: PrintJobStatus.RETRY_PENDING,
        attemptCount: 0,
        claimedByAgentId: null,
        claimToken: null,
        claimExpiresAt: null,
        nextAttemptAt: new Date(),
        failedAt: null,
        ambiguousAt: null,
        cancelledAt: null,
        lastErrorCode: 'MANUAL_RETRY',
        lastErrorMessage: reason,
      },
    });

    if (Number(retryResult.count ?? 0) !== 1) {
      throw new ConflictException({
        code: 'PRINT_JOB_TRANSITION_RACE',
        message: 'Print job state changed before the retry could be applied.',
      });
    }

    const updated = await this.db().printJob.findUnique({ where: { id } });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_JOB_MANUAL_RETRY,
      entityType: 'PrintJob',
      entityId: id,
      description: 'Print job manually released for retry.',
      metadata: {
        reason,
        previousStatus: job.status,
        previousAttemptCount: Number(job.attemptCount ?? 0),
        maxAttempts: Number(job.maxAttempts ?? 0),
        previousErrorCode: job.lastErrorCode ?? null,
      },
    });

    return { job: updated };
  }

  async cancelJob(
    user: AuthUserContext | undefined,
    jobId: string,
    dto: PrintJobAdminActionDto,
    selectedOutletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const identity = this.userIdentity(user);
    const id = this.cleanText(jobId, 80);
    const reason = this.cleanText(dto.reason, 500);

    const job = await this.db().printJob.findFirst({
      where: { id, businessId },
    });
    if (!job) throw new NotFoundException('Print job not found.');
    this.assertSelectedOutlet(selectedOutletId, job.outletId);
    await this.requireOutletPermission(
      user,
      businessId,
      job.outletId,
      'settings.printer.manage',
    );

    if ([PrintJobStatus.PRINTED, PrintJobStatus.CANCELLED].includes(job.status)) {
      throw new ConflictException(`Print job is already ${job.status}.`);
    }
    if (job.status === PrintJobStatus.PRINTING || job.printingStartedAt) {
      throw new ConflictException(
        'A job that has entered physical printing cannot be cancelled safely.',
      );
    }

    const cancelResult = await this.db().printJob.updateMany({
      where: {
        id,
        businessId,
        outletId: job.outletId,
        status: job.status,
        printingStartedAt: null,
      },
      data: {
        status: PrintJobStatus.CANCELLED,
        cancelledAt: new Date(),
        claimedByAgentId: null,
        claimToken: null,
        claimExpiresAt: null,
        nextAttemptAt: null,
        lastErrorCode: 'CANCELLED_BY_OPERATOR',
        lastErrorMessage: reason,
      },
    });

    if (Number(cancelResult.count ?? 0) !== 1) {
      throw new ConflictException({
        code: 'PRINT_JOB_TRANSITION_RACE',
        message:
          'Print job state changed before cancellation could be applied. Jobs that entered physical printing cannot be cancelled safely.',
      });
    }

    const updated = await this.db().printJob.findUnique({ where: { id } });

    await this.audit({
      businessId,
      userId: identity.userId,
      action: AuditAction.PRINT_JOB_CANCELLED,
      entityType: 'PrintJob',
      entityId: id,
      description: 'Print job cancelled by operator.',
      metadata: {
        reason,
        previousStatus: job.status,
        attemptCount: Number(job.attemptCount ?? 0),
        maxAttempts: Number(job.maxAttempts ?? 0),
        previousErrorCode: job.lastErrorCode ?? null,
      },
    });

    return { job: updated };
  }

}

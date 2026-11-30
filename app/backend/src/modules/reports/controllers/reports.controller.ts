import {
  BadRequestException,
  ForbiddenException,
  Controller,
  Get,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { explicitOutletScopes } from '../../../common/utils/request-outlet-scopes.util';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { ReportKind, ReportsService } from '../services/reports.service';

type AuthRequest = Request & {
  user: {
    userId?: string;
    id?: string;
    email: string;
    role: string;
    businessId: string;
  };
};

// These existing registers contain business-wide records/snapshots. Do not
// treat the active outlet header as authorization to read the entire business.
// Outlet-only providers will require independently verified data attribution.
const REPORT_RULES: Record<ReportKind, { module: PlatformModuleKey; permissions: string[] }> = {
  invoices: { module: PlatformModuleKey.BILL_ARCHIVE, permissions: ['reports.sales.view', 'billArchive.view'] },
  payments: { module: PlatformModuleKey.PAYMENTS, permissions: ['reports.payments.view', 'payments.view'] },
  cash: { module: PlatformModuleKey.PAYMENTS, permissions: ['reports.payments.view', 'payments.view', 'payments.cashDrawer.view'] },
  ledger: { module: PlatformModuleKey.LEDGER, permissions: ['ledger.view'] },
  inventory: { module: PlatformModuleKey.INVENTORY, permissions: ['reports.inventory.view', 'inventory.view', 'inventory.valuation.view'] },
  cbms: { module: PlatformModuleKey.IRD_FISCAL, permissions: ['ird.view', 'ird.auditPayload.view'] },
};

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly prisma: PrismaService,
    private readonly permissions: StaffPermissionService,
    private readonly policy: SubscriptionPolicyService,
  ) {}

  private async access(req: AuthRequest, query: Record<string, string> = {}) {
    const user = req.user;
    const businessId = user?.businessId;
    if (!businessId || !(user.userId || user.id)) throw new ForbiddenException('Authenticated business access is required.');
    if (query.businessId !== undefined && query.businessId !== businessId) throw new ForbiddenException('Requested business is not authorized.');
    const outlets = await this.prisma.outlet.findMany({ where: { businessId }, select: { id: true, status: true } });
    const explicit = explicitOutletScopes(req);
    if (explicit.length > 1) throw new BadRequestException('Conflicting report outlet contexts.');
    const selected = explicit[0];
    if (selected && !outlets.some(o => o.id === selected && o.status !== 'ARCHIVED')) throw new ForbiddenException('Report outlet is not available.');
    // A query outlet is not a supported calendar-range filter on these legacy
    // business-wide providers. Never silently present business data as outlet data.
    if (query.outletId && outlets.length > 1 && !query.businessDayId) throw new BadRequestException('Outlet-only reporting is not available for this register yet.');
    const permissionScopes = outlets.length ? outlets.map(o => o.id) : [undefined];
    const sets = await Promise.all(permissionScopes.map(id => this.permissions.getEffectivePermissions(user, businessId, id)));
    const permits = (keys: string[]) => sets.every(set => keys.every(key => hasPermission(set, key)));
    if (!permits(['reports.view'])) throw new ForbiddenException('Business-wide reports require report permission for every outlet.');
    const activeOutlets = outlets.filter(o => o.status !== 'ARCHIVED');
    // Business-level access is also required, even where no outlet exists.
    const assertModule = async (key: PlatformModuleKey) => {
      await this.policy.assertModuleOperationalAccess(businessId, key, null);
      await Promise.all(activeOutlets.map(o => this.policy.assertModuleOperationalAccess(businessId, key, o.id)));
    };
    await assertModule(PlatformModuleKey.REPORTS);
    const allowedKinds: ReportKind[] = [];
    const moduleChecks = new Map<PlatformModuleKey, Promise<boolean>>();
    const enabled = (key: PlatformModuleKey) => {
      let check = moduleChecks.get(key);
      if (!check) {
        check = assertModule(key).then(() => true, err => {
          if (err instanceof ForbiddenException) return false;
          throw err;
        });
        moduleChecks.set(key, check);
      }
      return check;
    };
    await Promise.all((Object.keys(REPORT_RULES) as ReportKind[]).map(async kind => {
      const rule = REPORT_RULES[kind];
      if (permits(rule.permissions) && await enabled(rule.module)) allowedKinds.push(kind);
    }));
    return { allowedKinds: (Object.keys(REPORT_RULES) as ReportKind[]).filter(kind => allowedKinds.includes(kind)), canExport: permits(['reports.export']), scope: 'BUSINESS_WIDE' as const };
  }

  private async requireKind(req: AuthRequest, kind: string, query: Record<string, string> = {}, exporting = false) {
    const access = await this.access(req, query);
    if (!access.allowedKinds.includes(kind as ReportKind)) throw new ForbiddenException('This report is not available with your assigned modules and permissions.');
    if (exporting && !access.canExport) throw new ForbiddenException('Report export permission is required.');
    return access;
  }

  @Get('context')
  async getContext(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    const access = await this.access(req, query);
    return { ...await this.reportsService.getContext(req.user.businessId, query), access };
  }

  @Get('overview')
  async getOverview(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    const access = await this.access(req, query);
    return this.reportsService.getOverview(req.user.businessId, query, access.allowedKinds);
  }

  @Get('register/:kind')
  async getRegister(
    @Req() req: AuthRequest,
    @Param('kind') kind: string,
    @Query() query: Record<string, string>,
  ) {
    await this.requireKind(req, kind, query);
    return this.reportsService.getRegister(req.user.businessId, kind, query);
  }

  @Get('export/:kind')
  async getExport(
    @Req() req: AuthRequest,
    @Param('kind') kind: string,
    @Query() query: Record<string, string>,
  ) {
    await this.requireKind(req, kind, query, true);
    return this.reportsService.getExport(req.user.businessId, kind, query);
  }

  // Compatibility endpoints retained for existing callers.
  @Get('tax-invoices')
  async getTaxInvoices(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    await this.requireKind(req, 'invoices', query);
    return this.reportsService.getLegacyTaxInvoices(req.user.businessId, query);
  }

  @Get('tax-invoices/:id')
  async getTaxInvoiceDetail(@Req() req: AuthRequest, @Param('id') id: string) {
    const access = await this.requireKind(req, 'invoices');
    return this.reportsService.getTaxInvoiceDetail(req.user.businessId, id, access.allowedKinds.includes('cbms'));
  }

  @Get('payment-receipts')
  async getPaymentReceipts(
    @Req() req: AuthRequest,
    @Query() query: Record<string, string>,
  ) {
    await this.requireKind(req, 'payments', query);
    return this.reportsService.getLegacyPaymentReceipts(req.user.businessId, query);
  }

  @Get('cash-sessions')
  async getCashSessions(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    await this.requireKind(req, 'cash', query);
    return this.reportsService.getLegacyCashSessions(req.user.businessId, query);
  }

  @Get('cash-sessions/:id')
  async getCashSessionDetail(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.requireKind(req, 'cash');
    return this.reportsService.getCashSessionDetail(req.user.businessId, id);
  }

  @Get('cbms-sync-logs')
  async getCbmsSyncLogs(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    await this.requireKind(req, 'cbms', query);
    return this.reportsService.getLegacyCbmsSyncLogs(req.user.businessId, query);
  }

  @Get('ledger-summary')
  async getLedgerSummary(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    await this.requireKind(req, 'ledger', query);
    return this.reportsService.getLegacyLedgerSummary(req.user.businessId, query);
  }

  @Get('inventory-summary')
  async getInventorySummary(
    @Req() req: AuthRequest,
    @Query() query: Record<string, string>,
  ) {
    await this.requireKind(req, 'inventory', query);
    return this.reportsService.getLegacyInventorySummary(req.user.businessId, query);
  }
}

import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { explicitOutletScopes } from '../../../common/utils/request-outlet-scopes.util';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';

/**
 * Fail-closed temporary boundary for business-wide analytics/marketing APIs.
 * A staff member must have the operation permission in EVERY business outlet
 * before using endpoints whose implementation still returns aggregate data.
 * CRM-R3-P2B2 will replace this gate with fully outlet-scoped queries.
 * Do not use this guard on customer identity or POS/billing APIs.
 */
@Injectable()
export class CrmBusinessWideScopeGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermissions: StaffPermissionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const businessId = String(user?.businessId || '').trim();
    const userId = String(user?.userId || user?.id || '').trim();
    if (!businessId || !userId) {
      throw new ForbiddenException('Authenticated business access required.');
    }
    if (user.role === 'OWNER') {
      // OWNER remains limited to the authenticated business by the upstream guards.
      return true;
    }

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(), context.getClass(),
    ]) || [];
    const alternatives = this.reflector.getAllAndOverride<string[]>(ANY_PERMISSIONS_KEY, [
      context.getHandler(), context.getClass(),
    ]) || [];
    if (!required.length && !alternatives.length) {
      throw new ForbiddenException('CRM business-wide access requires an explicit permission.');
    }
    const outlets = await this.prisma.outlet.findMany({
      where: { businessId },
      select: { id: true },
    });
    if (!outlets.length) {
      throw new ForbiddenException('No authorized CRM outlets are available.');
    }
    for (const outlet of outlets) {
      const permissions = await this.staffPermissions.getEffectivePermissions(
        user, businessId, outlet.id,
      );
      const has = (permission: string) => permissions.includes('*') || permissions.includes(permission);
      if (required.some((permission) => !has(permission)) ||
          (alternatives.length > 0 && !alternatives.some(has))) {
        throw new ForbiddenException('Business-wide CRM access requires permission for every outlet.');
      }
    }
    return true;
  }
}


// Checkout access is resolved inside the service transaction, against persisted
// order provenance. Internal settlement/cancellation callers do not use this
// HTTP boundary; they retain their existing transactional reconciliation.
export type CrmCheckoutAuthorize = (tx: Prisma.TransactionClient, orderId: string, customerId?: string | null, invoiceId?: string) => Promise<void>;

@Injectable()
export class CrmCheckoutScopeGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
    private readonly wide: CrmBusinessWideScopeGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const actor = request.user;
    const businessId = String(actor?.businessId || '').trim();
    const userId = String(actor?.userId || actor?.id || '').trim();
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]) || [];
    if (!businessId || !userId || !required.length) throw new ForbiddenException('CRM checkout permission required.');
    const isRead = request.method === 'GET';
    if (isRead) {
      const orderId = request.query?.orderId;
      if (orderId === undefined) return this.wide.canActivate(context);
      if (typeof orderId !== 'string' || !orderId.trim() || orderId !== orderId.trim()) throw new BadRequestException('A valid checkout order is required.');
    }
    const scopes = explicitOutletScopes(request);
    const policy = new SubscriptionPolicyService(this.prisma);
    const authorize: CrmCheckoutAuthorize = async (tx, orderId, customerId, invoiceId) => {
      if (!orderId || typeof orderId !== 'string') throw new ForbiddenException('An attributed checkout order is required.');
      // Lock the order before deriving scope and changing a reservation. A concurrent
      // order transfer/relink cannot change the provenance until this transaction ends.
      if (isRead) {
        if (orderId !== request.query?.orderId) throw new ForbiddenException('Checkout order does not match request.');
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} AND "businessId" = ${businessId} FOR SHARE`;
      } else {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} AND "businessId" = ${businessId} FOR UPDATE`;
      }
      const order = await tx.order.findFirst({
        where: { id: orderId, businessId },
        select: { customerId: true, businessDayId: true, tableId: true,
          businessDay: { select: { businessId: true, outletId: true } },
          table: { select: { businessId: true, outletId: true } } },
      });
      if (!order || (customerId != null && order.customerId !== customerId)) throw new ForbiddenException('Checkout order is not authorized.');
      const day = order.businessDay;
      const table = order.table;
      // A dated order must have valid day attribution. A table-only draft can
      // use its persisted table outlet. Conflicting provenance fails closed.
      if ((order.businessDayId && (!day || day.businessId !== businessId || !day.outletId)) ||
          (order.tableId && (!table || table.businessId !== businessId || !table.outletId)) ||
          (day?.outletId && table?.outletId && day.outletId !== table.outletId)) throw new ForbiddenException('Checkout outlet provenance is unresolved.');
      const outletId = day?.outletId || table?.outletId;
      if (!outletId || scopes.some(scope => scope !== outletId)) throw new ForbiddenException('Checkout outlet is not authorized.');
      const current = await tx.user.findFirst({ where: { id: userId, businessId, status: 'ACTIVE' }, select: { role: true } });
      if (!current) throw new ForbiddenException('Active staff access required.');
      if (current.role !== 'OWNER') {
        const access = await tx.userOutletAccess.findFirst({ where: { userId, businessId, outletId, isActive: true }, select: { permissions: true, role: true } });
        if (!access || required.some(permission => !hasPermission(access.role === 'OWNER' ? ['*'] : access.permissions, permission))) throw new ForbiddenException('Checkout outlet permission required.');
      }
      await policy.assertModuleOperationalAccess(businessId, 'CUSTOMER_CRM', outletId, tx);
      if (invoiceId) {
        const invoice = await tx.taxInvoice.findFirst({ where: { id: invoiceId, businessId, orderId, status: 'FINALIZED' }, select: { businessDay: { select: { businessId: true, outletId: true } } } });
        if (!invoice?.businessDay || invoice.businessDay.businessId !== businessId || invoice.businessDay.outletId !== outletId) throw new ForbiddenException('Invoice outlet does not match checkout.');
      }
    };
    request.crmCheckoutAuthorize = authorize;
    return true;
  }
}

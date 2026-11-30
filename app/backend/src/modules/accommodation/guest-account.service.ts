import { createHash } from 'crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PlatformModuleKey, Prisma } from '@prisma/client';
import { BillingService } from '../billing/services/billing.service';
import { SubscriptionPolicyService } from '../subscriptions/subscription-policy.service';
import { StaffPermissionService } from '../staff/services/staff-permission.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AddGuestEntryDto, AddGuestServiceChargeDto } from './guest-account.dto';
import { RoomFolioRoutingDto } from './room-food-order.dto';

const ROUTE_REQUEST = 'ROOM_FOLIO_ROUTING_REQUESTED';
const ROUTE_WITHDRAW = 'ROOM_FOLIO_ROUTING_WITHDRAWN';

type Actor = { businessId?: string | null; id?: string | null; userId?: string; role?: string | null };
const SERVICE_SOURCE_PREFIX = 'GUEST_SERVICE:';
// Reserved for a future governed POS-to-folio contract. P1 never writes these entries.
const ROOM_POS_SOURCE_PREFIX = 'ROOM_POS:';
const ZERO = () => new Prisma.Decimal(0);

/**
 * Operational guest account only: no invoice, payment, tax, stock, or POS settlement.
 * R6-P2 links completed, non-POS Guest Service requests to a single guest-account
 * entry. The reserved requestKey is deterministic and enforced by the existing
 * @@unique([accountId, requestKey]) constraint; no database migration is needed.
 */
@Injectable()
export class GuestAccountService {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService,
    private readonly policy: SubscriptionPolicyService, private readonly staff: StaffPermissionService) {}
  private tenant(user: Actor) { if (!user?.businessId) throw new ForbiddenException('Business context required'); return user.businessId; }
  private async reservation(businessId: string, propertyId: string, reservationId: string) {
    const row = await this.prisma.accommodationReservation.findFirst({ where: { id: reservationId, businessId, propertyId } });
    if (!row) throw new NotFoundException('Reservation not found');
    return row;
  }
  async list(user: Actor, propertyId: string) {
    const businessId = this.tenant(user);
    const property = await this.prisma.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true } });
    if (!property) throw new NotFoundException('Property not found');
    return this.prisma.accommodationReservation.findMany({ where: { businessId, propertyId, status: { not: 'CANCELLED' } }, select: { id:true, guestName:true, status:true, currency:true, estimatedTotal:true, arrivalDate:true, departureDate:true, unit: { select: { code:true } } }, orderBy: { createdAt:'desc' }, take: 100 });
  }
  /** Canonical POS calculation for one explicitly linked, unpaid room order.
   * No persisted charge, payment, invoice, stock movement or fiscal numbering.
   * Use the same database snapshot for source verification and all price reads. */
  async roomOrderQuote(user: Actor, propertyId: string, reservationId: string, orderId: string, outletId: string, unitId: string) {
    const businessId = this.tenant(user);
    const userId = String(user.userId || user.id || '').trim();
    if (!userId || !outletId || !unitId || !['OWNER', 'MANAGER'].includes(String(user.role))) {
      throw new ForbiddenException('Authorized hotel billing operator and current outlet required');
    }
    await this.staff.requireAny({ userId, businessId, role: user.role },
      ['pos.bill.finalize', 'pos.bill.settle', 'pos.bill.print'], businessId, outletId);
    return this.prisma.$transaction(tx => this.roomOrderQuoteInTransaction(tx, businessId, propertyId, reservationId, orderId, outletId, unitId), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
  }
  private async roomOrderQuoteInTransaction(tx: Prisma.TransactionClient, businessId: string, propertyId: string, reservationId: string, orderId: string, outletId: string, unitId: string) {
      for (const key of [PlatformModuleKey.HOTEL_ROOMS, PlatformModuleKey.POS]) {
        await this.policy.assertModuleOperationalAccess(businessId, key, outletId, tx);
      }
      const [property, reservation, outlet] = await Promise.all([
        tx.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true, posOutletId: outletId }, select: { id: true } }),
        tx.accommodationReservation.findFirst({ where: { id: reservationId, propertyId, businessId, unitId }, select: { id: true, unitId: true, status: true, currency: true } }),
        tx.outlet.findFirst({ where: { id: outletId, businessId, status: 'ACTIVE' }, select: { id: true } }),
      ]);
      if (!property || !reservation || !outlet) throw new NotFoundException('Room order not available in this hotel and outlet');
      const link = await tx.accommodationRoomPosOrder.findFirst({
        where: { businessId, propertyId, reservationId, unitId: reservation.unitId, outletId, orderId },
        include: { order: { include: { items: true, taxInvoice: { select: { id: true } } } } },
      });
      if (!link || link.order.businessId !== businessId || link.order.id !== orderId || link.order.orderOrigin !== 'ROOM_SERVICE') {
        throw new NotFoundException('Room order not available in this stay');
      }
      const order = link.order;
      if (reservation.status !== 'CHECKED_IN' || reservation.currency !== 'NPR' || order.businessDayId !== null ||
        order.tableId !== null || order.fulfillmentType !== null || order.status !== 'SENT_TO_KITCHEN' || order.isHeld || order.taxInvoice) {
        throw new ConflictException('Quote requires an active NPR stay and an unpaid, unheld, dispatched room order without a restaurant Business Day.');
      }
      const [stays, receipts, priorClaims] = await Promise.all([
        tx.accommodationReservation.count({ where: { businessId, propertyId, unitId: reservation.unitId, status: 'CHECKED_IN' } }),
        tx.paymentReceipt.count({ where: { orderId } }),
        tx.accommodationGuestEntry.count({ where: { businessId, requestKey: ROOM_POS_SOURCE_PREFIX + orderId } }),
      ]);
      if (stays !== 1 || receipts || priorClaims) throw new ConflictException('Existing stay, payment or folio evidence requires reconciliation.');
      const active = order.items.filter(item => item.status !== 'CANCELLED');
      if (!active.length || active.some(item => item.businessId !== businessId || item.status !== 'SENT' ||
        !item.taxTreatmentSnapshot || !item.taxClassificationSourceSnapshot || !item.taxClassificationEffectiveFromSnapshot || !item.taxClassificationCapturedAt ||
        (item.taxClassificationSourceSnapshot !== 'SYSTEM' && (!Number.isInteger(item.taxClassificationVersionSnapshot) || Number(item.taxClassificationVersionSnapshot) < 1)) ||
        (item.taxTreatmentSnapshot === 'TAXABLE' && item.vatIncludedSnapshot === null) ||
        !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || !item.totalPrice.isFinite() || item.totalPrice.lt(0))) {
        throw new ConflictException('Resolve incomplete order items or tax classification snapshots before requesting a quote.');
      }
      const preview = await this.billing.getOrderBillPreview(businessId, orderId, undefined, tx);
      if (preview.order.id !== orderId || preview.fiscalDisposition !== null) {
        throw new ConflictException('Special fiscal treatment requires review before a room quote.');
      }
      const fingerprint = createHash('sha256').update(JSON.stringify({ version: 1, businessId, propertyId, reservationId, outletId, unitId, orderId, orderUpdatedAt: order.updatedAt.toISOString(), items: active.map(item => [item.id, item.quantity, item.updatedAt.toISOString()]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))), totals: preview.totals, tax: preview.tax })).digest('hex');
      const routing = await this.readRoomFolioRouting(tx, businessId, propertyId, reservationId, orderId, outletId, unitId, fingerprint);
      return { orderId, orderNumber: order.orderNumber, reservationId, orderUpdatedAt: order.updatedAt, fingerprint, routing: routing.state,
        quotedAt: new Date(), totals: preview.totals, tax: preview.tax,
        currency: null, postingEnabled: false as const, status: 'CANONICAL_POS_QUOTE_ONLY' as const,
        notice: 'Canonical POS calculation only. Source currency and hotel-specific tax or fee treatment are not verified. Not a folio charge, invoice, payment or checkout authorization.' };
  }
  /** Operational routing only. Canonical lifecycle events are the audit trail;
   * no amount is posted, no guest entry or fiscal document is created. */
  private async readRoomFolioRouting(tx: Prisma.TransactionClient, businessId: string, propertyId: string, reservationId: string, orderId: string, outletId: string, unitId: string, fingerprint: string) {
    const events = await tx.orderLifecycleLog.findMany({ where: { businessId, orderId, action: { in: [ROUTE_REQUEST, ROUTE_WITHDRAW] } }, select: { id: true, action: true, metadata: true, createdAt: true }, take: 101 });
    if (events.length > 100) throw new ConflictException('Room routing history requires review.');
    const requests = new Map<string, { id: string; requestKey: string; fingerprint: string; createdAt: Date }>();
    const withdrawals = new Set<string>();
    const keys = new Set<string>();
    for (const event of events) {
      const m = event.metadata;
      if (!m || typeof m !== 'object' || Array.isArray(m) || m.version !== 1 || m.propertyId !== propertyId || m.reservationId !== reservationId || m.outletId !== outletId || m.unitId !== unitId || m.postingEnabled !== false) throw new ConflictException('Room routing evidence is inconsistent.');
      if (event.action === ROUTE_REQUEST) {
        if (typeof m.requestKey !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(m.requestKey) || keys.has(m.requestKey) || typeof m.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(m.fingerprint)) throw new ConflictException('Room routing request evidence is inconsistent.');
        keys.add(m.requestKey); requests.set(event.id, { id: event.id, requestKey: m.requestKey, fingerprint: m.fingerprint, createdAt: event.createdAt });
      } else {
        if (typeof m.requestId !== 'string' || withdrawals.has(m.requestId)) throw new ConflictException('Room routing withdrawal evidence is inconsistent.');
        withdrawals.add(m.requestId);
      }
    }
    if ([...withdrawals].some(id => !requests.has(id))) throw new ConflictException('Room routing withdrawal has no original request.');
    const active = [...requests.values()].filter(r => !withdrawals.has(r.id));
    if (active.length > 1) throw new ConflictException('Multiple pending room routing requests require review.');
    const current = active[0];
    return { requests, withdrawals, current, state: current ? { status: current.fingerprint === fingerprint ? 'REQUESTED' as const : 'STALE_REVIEW' as const, requestId: current.id, requestedAt: current.createdAt } : { status: 'NONE' as const, requestId: null, requestedAt: null } };
  }
  async requestRoomFolioRouting(user: Actor, propertyId: string, unitId: string, orderId: string, outletId: string, dto: RoomFolioRoutingDto) {
    const businessId = this.tenant(user);
    const userId = String(user.userId || user.id || '').trim();
    if (!userId || !outletId || !unitId || !['OWNER','MANAGER'].includes(String(user.role))) throw new ForbiddenException('Authorized hotel billing operator required');
    if (!['REQUEST','WITHDRAW'].includes(dto.operation) || !/^[a-f0-9]{64}$/.test(dto.expectedFingerprint) || !/^[a-zA-Z0-9_-]{16,100}$/.test(dto.requestKey) || (dto.operation === 'WITHDRAW' && !dto.expectedRequestId) || (dto.operation === 'REQUEST' && dto.expectedRequestId)) throw new BadRequestException('Invalid routing request');
    await this.staff.require({ userId, businessId, role: user.role }, 'pos.bill.finalize', businessId, outletId);
    return this.prisma.$transaction(async tx => {
      // Match Orders dispatch -> room -> order lock order; serialize competing routing and cancellation.
      await tx.$queryRaw(Prisma.sql`WITH advisory_lock AS (SELECT pg_advisory_xact_lock(hashtext(${`orders:production-dispatch:${businessId}:${orderId}`}))) SELECT 1::int AS "acquired" FROM advisory_lock`);
      const room = await tx.$queryRaw<Array<{id:string}>>`SELECT "id" FROM "AccommodationUnit" WHERE "id"=${unitId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} AND "isActive"=true FOR UPDATE`;
      if (!room.length) throw new NotFoundException('Active room not found');
      const stay = await tx.$queryRaw<Array<{id:string}>>`SELECT "id" FROM "AccommodationReservation" WHERE "id"=${dto.expectedReservationId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} AND "unitId"=${unitId} FOR UPDATE`;
      if (!stay.length) throw new NotFoundException('Stay not found');
      const locked = await tx.$queryRaw<Array<{id:string}>>`SELECT "id" FROM "Order" WHERE "id"=${orderId} AND "businessId"=${businessId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Order not found');
      const actor = await tx.user.findFirst({ where: { id: userId, businessId, status: 'ACTIVE', role: { in: ['OWNER','MANAGER'] } }, select: { id: true, role: true } });
      if (!actor) throw new ForbiddenException('Current authorized operator required');
      await this.staff.require({ userId: actor.id, businessId, role: actor.role }, 'pos.bill.finalize', businessId, outletId);
      const quote = await this.roomOrderQuoteInTransaction(tx, businessId, propertyId, dto.expectedReservationId, orderId, outletId, unitId);
      const routing = await this.readRoomFolioRouting(tx, businessId, propertyId, dto.expectedReservationId, orderId, outletId, unitId, quote.fingerprint);
      if (quote.fingerprint !== dto.expectedFingerprint) throw new ConflictException('The order or calculation changed. Recalculate before recording a routing request.');
      const context = { version: 1, propertyId, reservationId: dto.expectedReservationId, outletId, unitId, postingEnabled: false };
      if (dto.operation === 'REQUEST') {
        const prior = [...routing.requests.values()].find(r => r.requestKey === dto.requestKey);
        if (prior) {
          if (prior.fingerprint !== quote.fingerprint || routing.withdrawals.has(prior.id)) throw new ConflictException('Routing request key has already been used. Refresh before requesting again.');
          return { status: 'REQUESTED' as const, requestId: prior.id, postingEnabled: false as const };
        }
        if (routing.current) throw new ConflictException('A routing request already exists. Withdraw it before requesting again.');
        if (routing.requests.size + routing.withdrawals.size >= 99) throw new ConflictException('Routing history limit reached. Review before creating another request.');
        const created = await tx.orderLifecycleLog.create({ data: { businessId, orderId, action: ROUTE_REQUEST, performedByUserId: actor.id, metadata: { ...context, requestKey: dto.requestKey, fingerprint: quote.fingerprint } } });
        return { status: 'REQUESTED' as const, requestId: created.id, postingEnabled: false as const };
      }
      if (routing.withdrawals.has(dto.expectedRequestId!)) return { status: 'WITHDRAWN' as const, requestId: dto.expectedRequestId!, postingEnabled: false as const };
      if (!routing.current || routing.current.id !== dto.expectedRequestId) throw new ConflictException('Routing request changed. Refresh before withdrawal.');
      await tx.orderLifecycleLog.create({ data: { businessId, orderId, action: ROUTE_WITHDRAW, performedByUserId: actor.id, metadata: { ...context, requestId: routing.current.id } } });
      return { status: 'WITHDRAWN' as const, requestId: routing.current.id, postingEnabled: false as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  }
  async detail(user: Actor, propertyId: string, reservationId: string) {
    const businessId = this.tenant(user);
    return this.prisma.$transaction(async tx => {
    const reservation = await tx.accommodationReservation.findFirst({ where: { id: reservationId, businessId, propertyId } });
    if (!reservation) throw new NotFoundException('Reservation not found');
    const property = await tx.accommodationProperty.findFirst({
      where: { id: propertyId, businessId, isActive: true }, select: { posOutletId: true },
    });
    if (!property?.posOutletId) throw new NotFoundException('Active hotel inventory/serving outlet unavailable');
    const [account, linkedRows, services, otherRoomLinks] = await Promise.all([
      tx.accommodationGuestAccount.findFirst({ where: { reservationId, businessId, propertyId },
        include: { entries: { orderBy: [{ createdAt:'asc' }, { id:'asc' }], take: 501 } } }),
      tx.accommodationRoomPosOrder.findMany({
        where: { reservationId, businessId, propertyId, unitId: reservation.unitId, outletId: property.posOutletId },
        orderBy: { createdAt: 'desc' }, take: 101,
        include: { order: { select: { id: true, businessId: true, orderOrigin: true,
          orderNumber: true, status: true, createdAt: true,
          taxInvoice: { select: { id: true, businessId: true, orderId: true,
            invoiceCode: true, status: true, grandTotal: true, customerPayableAmount: true,
            finalizedAt: true } },
          items: { select: { status: true, totalPrice: true } } } } },
      }),
      tx.accommodationGuestServiceRequest.findMany({
        where: { reservationId, businessId, propertyId },
        orderBy: { createdAt: 'desc' }, take: 101,
        select: { id: true, unitId: true, category: true, description: true,
          status: true, createdAt: true, completedAt: true },
      }),
      tx.accommodationRoomPosOrder.count({ where: { reservationId, businessId, propertyId, OR: [{ outletId: { not: property.posOutletId } }, { unitId: { not: reservation.unitId } }] } }),
    ]);
    if (account && account.entries.length > 500) throw new ConflictException('Guest account exceeds 500 entries. Review the complete ledger before calculating an estimate.');
    const operating = await this.reviewOperatingEntries(tx, businessId, propertyId, reservation, account);
    // R6-P3-P2: independently inspect Lane-B POS tender receipts. The source
    // contains NO authoritative currency key for the invoice or payment receipt.
    // This report can establish reference integrity, not folio posting eligibility.
    // Include voided/refunded receipts so operators can review lifecycle changes.
    // Hard cap: fail CLOSED on incomplete evidence rather than implying no tender.
    const scopedRoomRows = linkedRows.filter(link => link.order.id === link.orderId && link.order.businessId === businessId && link.order.orderOrigin === 'ROOM_SERVICE');
    const sourceOrderIds = [...new Set(scopedRoomRows.map(row => row.orderId))];
    const receiptBatch = sourceOrderIds.length ? await tx.paymentReceipt.findMany({
      where: { businessId, orderId: { in: sourceOrderIds }, source: 'PosInvoice' },
      select: { id: true, orderId: true, taxInvoiceId: true, outletId: true,
        receiptNumber: true, method: true, status: true, settlementStatus: true,
        amount: true, createdAt: true,
        parts: { select: { method: true, settlementStatus: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 501,
    }) : [];
    const receiptsComplete = receiptBatch.length <= 500;
    const receiptsByOrder = new Map<string, typeof receiptBatch>();
    if (receiptsComplete) for (const receipt of receiptBatch) {
      if (!receipt.orderId) continue;
      const group = receiptsByOrder.get(receipt.orderId) || [];
      group.push(receipt);
      receiptsByOrder.set(receipt.orderId, group);
    }
    // Room-service POS orders remain separate. Raw, pre-tax/pre-discount item
    // subtotals are for reconciliation ONLY and never become guest-account entries.
    // R6-P3-P1: A read-only source contract. Source and finalized fiscal invoice
    // identities are checked independently before invoice metadata is exposed.
    // Even a finalized invoice is NOT permission to create a hotel folio charge:
    // its currency, payments and settlement authority need Lane-B integration.
    // Never derive a billable amount from POS item subtotals.
    const linkedRoomOrders = scopedRoomRows.slice(0, 100).map(link => {
      const verifiedLink = link.order.businessId === businessId &&
        link.order.id === link.orderId && link.unitId === reservation.unitId && link.order.orderOrigin === 'ROOM_SERVICE';
      const invoice = link.order.taxInvoice;
      const verifiedInvoice = !!invoice && invoice.businessId === businessId && invoice.orderId === link.orderId;
      const existingReservedEntry = (account?.entries || []).some(entry =>
        entry.requestKey === ROOM_POS_SOURCE_PREFIX + link.orderId);
      const financialSourceState = !verifiedLink || (invoice && !verifiedInvoice)
        ? 'SOURCE_INTEGRITY_REVIEW' as const
        : existingReservedEntry ? 'EXISTING_OPERATING_ENTRY_REVIEW' as const
        : !invoice ? 'AWAITING_FINAL_INVOICE' as const
        : invoice.status === 'VOIDED' ? 'VOIDED_INVOICE_REVIEW' as const
        : invoice.status === 'FINALIZED' ? 'FINAL_INVOICE_REFERENCE_ONLY' as const
        : 'SOURCE_INTEGRITY_REVIEW' as const;
      const sourceReceipts = receiptsComplete && verifiedLink ? (receiptsByOrder.get(link.orderId) || []) : [];
      const validReceipt = (receipt: (typeof receiptBatch)[number]) =>
        receipt.taxInvoiceId === invoice?.id &&
        receipt.outletId === link.outletId;
      const receiptReferenceMismatch = sourceReceipts.some(receipt => !validReceipt(receipt));
      // Voided/refunded/failed receipts are historical evidence, not active tender.
      const activeReceipts = sourceReceipts.filter(receipt =>
        !['Voided', 'Refunded', 'Failed'].includes(receipt.status));
      const tenderEvidenceState = !receiptsComplete ? 'EVIDENCE_LIMIT_REVIEW' as const
        : !verifiedLink || (invoice && !verifiedInvoice) ? 'SOURCE_INTEGRITY_REVIEW' as const
        : receiptReferenceMismatch ? 'RECEIPT_REFERENCE_REVIEW' as const
        : link.order.status === 'CANCELLED' ? 'CANCELLED_POS_ORDER_REVIEW' as const
        : !invoice || invoice.status !== 'FINALIZED' ? 'INVOICE_NOT_FINAL_REVIEW' as const
        : activeReceipts.length > 1 ? 'MULTIPLE_ACTIVE_RECEIPTS_REVIEW' as const
        : activeReceipts.length === 1 ? 'POS_TENDER_REFERENCE_FOUND' as const
        : 'NO_ACTIVE_POS_TENDER_REFERENCE' as const;
      const tenderEvidence = {
        state: tenderEvidenceState,
        complete: receiptsComplete,
        // These receipt values are NOT currency-labelled or summed into a folio.
        activeReceiptCount: receiptsComplete ? activeReceipts.length : null,
        historicalReceiptCount: receiptsComplete ? sourceReceipts.length : null,
        receipts: sourceReceipts.filter(validReceipt).map(receipt => ({
          receiptNumber: receipt.receiptNumber,
          method: receipt.method, status: receipt.status,
          settlementStatus: receipt.settlementStatus,
          amount: receipt.amount.toFixed(2), createdAt: receipt.createdAt,
          invoiceReferenceVerified: validReceipt(receipt),
          parts: receipt.parts.map(part => ({
            method: part.method, settlementStatus: part.settlementStatus,
          })),
        })),
        postingEnabled: false as const,
      };
      const activeItems = link.order.items.filter(item => item.status !== 'CANCELLED');
      const itemSubtotal = activeItems.reduce((sum, item) => sum.plus(item.totalPrice), ZERO());
      return { orderId: link.orderId, orderNumber: link.order.orderNumber,
        status: link.order.status, createdAt: link.order.createdAt,
        itemCount: activeItems.length, itemSubtotal: itemSubtotal.toFixed(2),
        sourceLinkVerified: verifiedLink,
        financialSourceState, tenderEvidence,
        fiscalInvoice: verifiedLink && verifiedInvoice && invoice ? {
          invoiceCode: invoice.invoiceCode, status: invoice.status,
          // These are POS invoice values, NOT hotel guest-account values.
          grandTotal: invoice.status === 'FINALIZED' ? invoice.grandTotal.toFixed(2) : null,
          customerPayableAmount: invoice.status === 'FINALIZED' && invoice.customerPayableAmount
            ? invoice.customerPayableAmount.toFixed(2) : null,
          finalizedAt: invoice.finalizedAt,
        } : null,
        postingEnabled: false as const,
        accountingStatus: 'POS_ACTIVITY_ONLY_NOT_FOLIO_POSTED' as const };
    });
    const entries = (account?.entries || []).map(entry => ({ ...entry,
      sourceKind: entry.requestKey.startsWith(SERVICE_SOURCE_PREFIX) && !operating.issues.some(issue => issue.entryId === entry.id) ? 'GUEST_SERVICE' as const : null,
      sourceRequestId: entry.requestKey.startsWith(SERVICE_SOURCE_PREFIX)
        ? entry.requestKey.slice(SERVICE_SOURCE_PREFIX.length) : null,
    }));
    const existingSources = new Map((account?.entries || [])
      .filter(entry => entry.kind === 'CHARGE' && entry.requestKey.startsWith(SERVICE_SOURCE_PREFIX))
      .map(entry => [entry.requestKey, entry]));
    const guestServiceSources = services.slice(0, 100).map(service => {
      const candidate = existingSources.get(SERVICE_SOURCE_PREFIX + service.id);
      const charge = candidate && !operating.issues.some(issue => issue.entryId === candidate.id) ? candidate : null;
      return {
        id: service.id, unitId: service.unitId, category: service.category,
        description: service.description, status: service.status,
        createdAt: service.createdAt, completedAt: service.completedAt,
        linkedEntryId: charge?.id || null,
        linkedChargeAmount: charge?.amount.toFixed(2) || null,
        eligibleForOperatingCharge: operating.issues.length === 0 && reservation.status === 'CHECKED_IN' && service.unitId === reservation.unitId &&
          service.status === 'COMPLETED' && Boolean(service.completedAt) && !charge,
      };
    });
    const charges = operating.charges;
    const credits = operating.credits;
    const estimate = reservation.estimatedTotal.plus(charges).minus(credits);
    const reasons = ['CANONICAL_HOTEL_FISCAL_CONTEXT_REQUIRED', 'HOTEL_SETTLEMENT_AUTHORITY_REQUIRED'];
    if (operating.issues.length) reasons.push('OPERATING_ENTRY_INTEGRITY_REVIEW');
    if (otherRoomLinks || scopedRoomRows.length !== linkedRows.length) reasons.push('ROOM_ORDER_SCOPE_REVIEW');
    if (linkedRows.length > 100 || services.length > 100 || !receiptsComplete) reasons.push('INCOMPLETE_SOURCE_EVIDENCE');
    if (linkedRoomOrders.some(order => !order.sourceLinkVerified || order.financialSourceState.endsWith('REVIEW') || order.tenderEvidence.state === 'RECEIPT_REFERENCE_REVIEW')) reasons.push('POS_REFERENCE_REVIEW');
    if (guestServiceSources.some(service => service.status === 'COMPLETED' && !service.linkedEntryId)) reasons.push('COMPLETED_SERVICE_REVIEW');
    if (linkedRoomOrders.some(order => !['CANCELLED','SETTLED','COMPLETED'].includes(order.status))) reasons.push('UNRESOLVED_ROOM_ORDERS');
    return { reservationId, guestName: reservation.guestName, status: reservation.status, currency: reservation.currency,
      roomEstimate: reservation.estimatedTotal.toFixed(2), projectedBalance: operating.issues.length ? null : estimate.toFixed(2),
      folioReadiness: { operatingCharges: operating.issues.length ? null : charges.toFixed(2), operatingCredits: operating.issues.length ? null : credits.toFixed(2),
        entryIssues: operating.issues, operatingWritesAllowed: !operating.issues.length && ['CONFIRMED','CHECKED_IN'].includes(reservation.status),
        fiscalPostingEnabled: false as const, settlementEnabled: false as const, reasons },
      entryCurrency: account?.currency || reservation.currency, entries, guestServiceSources, guestServiceSourcesHasMore: services.length > 100,
      linkedRoomOrders, linkedRoomOrdersHasMore: linkedRows.length > 100,
      accountingStatus: 'ESTIMATE_ONLY_NOT_SETTLED',
      billingContract: {
        version: 'R6-P3-P2', status: 'READ_ONLY_CONTRACT_REVIEW',
        postingEnabled: false as const, currencyProven: false as const,
        receiptEvidenceComplete: receiptsComplete,
        sourceOrderCount: sourceOrderIds.length,
        // Payment SettlementStatus tracks tender/bank settlement, NOT folio payment.
        settlementAuthority: 'LANE_B_POS_ONLY' as const,
        notice: 'POS invoice and tender references are checked independently. This is not a customer balance, currency conversion, or proof of hotel folio settlement.',
      },
      notice: 'Operational estimate only. Completed guest services may have confirmed operating charges. Room POS invoice and tender records are READ-ONLY references: their currency and folio settlement authority are not established. No POS charge posting, invoicing, payment, settlement, or inventory action occurs.' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
  }
  private async reviewOperatingEntries(tx: Prisma.TransactionClient, businessId: string, propertyId: string,
    reservation: { id: string; unitId: string; currency: string; estimatedTotal: Prisma.Decimal },
    account: { currency: string; entries: Array<{ id: string; requestKey: string; kind: string; amount: Prisma.Decimal; createdAt: Date }> } | null) {
    const entries = account?.entries || [];
    const issues: Array<{ entryId: string | null; code: string }> = [];
    const charges = ZERO(); const credits = ZERO();
    if (account && account.currency !== reservation.currency) issues.push({ entryId: null, code: 'ACCOUNT_CURRENCY_MISMATCH' });
    if (entries.length > 500) issues.push({ entryId: null, code: 'ENTRY_LIMIT_REVIEW' });
    const sourceKeys = [...new Set(entries.filter(e => e.requestKey.toUpperCase().startsWith(SERVICE_SOURCE_PREFIX)).map(e => e.requestKey))];
    const [sources, claims] = sourceKeys.length ? await Promise.all([
      tx.accommodationGuestServiceRequest.findMany({ where: { businessId, propertyId, id: { in: sourceKeys.map(key => key.slice(SERVICE_SOURCE_PREFIX.length)) } }, select: { id: true, reservationId: true, unitId: true, status: true, completedAt: true } }),
      tx.accommodationGuestEntry.findMany({ where: { businessId, propertyId, requestKey: { in: sourceKeys } }, select: { id: true, requestKey: true }, take: 1001 }),
    ]) : [[], []];
    const byId = new Map(sources.map(source => [source.id, source]));
    const counts = new Map<string, number>();
    for (const claim of claims) counts.set(claim.requestKey, (counts.get(claim.requestKey) || 0) + 1);
    if (claims.length > 1000) issues.push({ entryId: null, code: 'SOURCE_CLAIM_LIMIT_REVIEW' });
    let debit = charges, credit = credits;
    for (const entry of entries) {
      let code: string | null = null;
      const key = entry.requestKey.toUpperCase();
      if (!entry.amount.isFinite() || entry.amount.lte(0) || !['CHARGE','CREDIT'].includes(entry.kind)) code = 'INVALID_ENTRY';
      else if (key.startsWith(ROOM_POS_SOURCE_PREFIX)) code = 'UNAUTHORIZED_POS_ENTRY';
      else if (key.startsWith(SERVICE_SOURCE_PREFIX)) {
        const source = byId.get(entry.requestKey.slice(SERVICE_SOURCE_PREFIX.length));
        if (!entry.requestKey.startsWith(SERVICE_SOURCE_PREFIX) || entry.kind !== 'CHARGE' || !source || source.reservationId !== reservation.id || source.unitId !== reservation.unitId || source.status !== 'COMPLETED' || !source.completedAt || source.completedAt > entry.createdAt || counts.get(entry.requestKey) !== 1) code = 'SERVICE_SOURCE_INTEGRITY_REVIEW';
      }
      if (code) { issues.push({ entryId: entry.id, code }); continue; }
      if (entry.kind === 'CHARGE') debit = debit.plus(entry.amount); else credit = credit.plus(entry.amount);
    }
    if (reservation.estimatedTotal.plus(debit).minus(credit).lt(0)) issues.push({ entryId: null, code: 'NEGATIVE_OPERATING_ESTIMATE' });
    return { issues, charges: debit, credits: credit };
  }
  async add(user: Actor, propertyId: string, reservationId: string, dto: AddGuestEntryDto) {
    const businessId = this.tenant(user); await this.reservation(businessId, propertyId, reservationId);
    if (!user.id) throw new ForbiddenException('Authenticated actor required');
    // The manual endpoint may NEVER impersonate a source-linked entry.
    if (dto.requestKey.trim() !== dto.requestKey || !/^[a-zA-Z0-9_-]{8,80}$/.test(dto.requestKey) || dto.description.trim().length < 3 ||
        dto.requestKey.toUpperCase().startsWith(SERVICE_SOURCE_PREFIX) ||
        dto.requestKey.toUpperCase().startsWith(ROOM_POS_SOURCE_PREFIX)) {
      throw new BadRequestException('Request key reserved for source-verified charges');
    }
    const property = await this.prisma.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true }, select: { id: true } });
    if (!property) throw new NotFoundException('Active hotel not found');
    const amount = new Prisma.Decimal(dto.amount);
    if (!amount.isFinite() || amount.lte(0)) throw new BadRequestException('Amount must be positive');
    return this.prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{id:string}>>`SELECT "id" FROM "AccommodationReservation" WHERE "id"=${reservationId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Reservation not found');
      const current = await tx.accommodationReservation.findFirst({ where: { id: reservationId, businessId, propertyId } });
      if (!current) throw new NotFoundException('Reservation not found');
      const existing = await tx.accommodationGuestAccount.findFirst({ where: { reservationId, businessId, propertyId }, include: { entries: { take: 501 } } });
      if (existing && existing.currency !== current.currency) throw new ConflictException('Guest account currency differs from reservation');
      const retry = existing?.entries.find(entry => entry.requestKey === dto.requestKey);
      if (retry) {
        if (retry.kind !== dto.kind || retry.amount.toFixed(2) !== amount.toFixed(2) || retry.description !== dto.description.trim()) throw new BadRequestException('Request key reused with different entry');
        return retry;
      }
      if (current.status !== 'CONFIRMED' && current.status !== 'CHECKED_IN') throw new ConflictException('Closed bookings do not accept new operating entries. Use governed financial correction when available');
      const account = existing || await tx.accommodationGuestAccount.upsert({
        where: { reservationId_businessId_propertyId: { reservationId, businessId, propertyId } }, create: { businessId, propertyId, reservationId, currency: current.currency },
        update: {}, include: { entries: { take: 501 } },
      });
      if (account.currency !== current.currency) throw new ConflictException('Guest account currency differs from reservation');
      const review = await this.reviewOperatingEntries(tx, businessId, propertyId, current, account);
      if (review.issues.length) throw new ConflictException('Existing operating account requires source reconciliation before new entries.');
      const existingCredits = account.entries.reduce((sum, entry) => sum.plus(entry.kind === 'CHARGE' ? entry.amount : entry.amount.neg()), ZERO());
      if (dto.kind === 'CREDIT' && current.estimatedTotal.plus(existingCredits).lt(amount)) throw new BadRequestException('Credit exceeds estimated account balance');
      return tx.accommodationGuestEntry.create({ data: { businessId, propertyId, accountId: account.id, kind: dto.kind, amount, description: dto.description.trim(), requestKey: dto.requestKey, createdByUserId: user.id || null } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  }

  /**
   * Read-only reconciliation of operational entries and guest-service source links.
   * Dates are UTC calendar bounds, [from, to); at most 93 days, 500 entries and
   * 500 completed service sources. Never return a partial dataset as complete.
   * No fiscal status, invoice, or payment state is inferred from these records.
   */
  async reconciliation(user: Actor, propertyId: string, from: string, to: string) {
    const businessId = this.tenant(user);
    return this.prisma.$transaction(async tx => {
    const parseDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Use YYYY-MM-DD report dates');
      const date = new Date(value + 'T00:00:00.000Z');
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
        throw new BadRequestException('Invalid reconciliation date');
      return date;
    };
    const start = parseDate(from), end = parseDate(to);
    const days = (end.getTime() - start.getTime()) / 86400000;
    if (days < 1 || days > 93) throw new BadRequestException('Select a report period of 1 to 93 days');
    const property = await tx.accommodationProperty.findFirst({
      where: { id: propertyId, businessId, isActive: true }, select: { id: true, name: true, timezone: true },
    });
    if (!property) throw new NotFoundException('Active hotel not found');
    const [entryBatch, completedBatch, roomPosLinks] = await Promise.all([
      tx.accommodationGuestEntry.findMany({
        where: { businessId, propertyId, createdAt: { gte: start, lt: end } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 501,
        include: { account: { select: { reservationId: true, currency: true,
          reservation: { select: { guestName: true, currency: true, status: true, unitId: true, unit: { select: { code: true } } } },
        } } },
      }),
      tx.accommodationGuestServiceRequest.findMany({
        where: { businessId, propertyId, status: 'COMPLETED', completedAt: { gte: start, lt: end } },
        select: { id: true, reservationId: true, unitId: true, category: true,
          description: true, status: true, completedAt: true },
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }], take: 501,
      }),
      tx.accommodationRoomPosOrder.count({ where: {
        businessId, propertyId, createdAt: { gte: start, lt: end },
      } }),
    ]);
    if (entryBatch.length > 500 || completedBatch.length > 500) {
      throw new BadRequestException('Reconciliation exceeds 500 entries or completed services. Narrow the date range; no partial results were returned.');
    }
    const sourceKeys = [...new Set(entryBatch.map(entry => entry.requestKey)
      .filter(key => key.startsWith(SERVICE_SOURCE_PREFIX))
      .map(key => key.slice(SERVICE_SOURCE_PREFIX.length)))];
    const sources = sourceKeys.length ? await tx.accommodationGuestServiceRequest.findMany({
      where: { businessId, propertyId, id: { in: sourceKeys } },
      select: { id: true, reservationId: true, unitId: true, status: true, completedAt: true },
    }) : [];
    const sourceById = new Map(sources.map(source => [source.id, source]));
    const claimKeys = [...new Set([...sourceKeys, ...completedBatch.map(service => service.id)].map(id => SERVICE_SOURCE_PREFIX + id))];
    const claims = claimKeys.length ? await tx.accommodationGuestEntry.findMany({ where: { businessId, propertyId, requestKey: { in: claimKeys } }, select: { id: true, requestKey: true, kind: true, amount: true, createdAt: true, account: { select: { reservationId: true, currency: true, reservation: { select: { currency: true, unitId: true } } } } }, take: 1001 }) : [];
    if (claims.length > 1000) throw new ConflictException('Source claim evidence exceeds 1000 entries. Review the complete ledger.');
    const claimCounts = new Map<string, number>();
    for (const claim of claims) claimCounts.set(claim.requestKey, (claimCounts.get(claim.requestKey) || 0) + 1);
    const entries = entryBatch.map(entry => {
      const linked = entry.requestKey.startsWith(SERVICE_SOURCE_PREFIX);
      const sourceId = linked ? entry.requestKey.slice(SERVICE_SOURCE_PREFIX.length) : null;
      const source = sourceId ? sourceById.get(sourceId) : null;
      let classification: 'VERIFIED_SERVICE' | 'MANUAL_CHARGE' | 'MANUAL_CREDIT' |
        'SOURCE_MISSING' | 'SOURCE_STAY_MISMATCH' | 'SOURCE_NOT_COMPLETED' | 'SOURCE_CHARGED_TOO_EARLY' | 'INVALID_SOURCE_KIND' | 'UNAUTHORIZED_POS_ENTRY' | 'INVALID_ENTRY' | 'ACCOUNT_CURRENCY_MISMATCH' | 'DUPLICATE_SERVICE_CLAIM';
      if (entry.account.currency !== entry.account.reservation.currency) classification = 'ACCOUNT_CURRENCY_MISMATCH';
      else if (!entry.amount.isFinite() || entry.amount.lte(0)) classification = 'INVALID_ENTRY';
      else if (entry.requestKey.toUpperCase().startsWith(ROOM_POS_SOURCE_PREFIX)) classification = 'UNAUTHORIZED_POS_ENTRY';
      else if (!linked && entry.requestKey.toUpperCase().startsWith(SERVICE_SOURCE_PREFIX)) classification = 'INVALID_SOURCE_KIND';
      else if (!linked) classification = entry.kind === 'CHARGE' ? 'MANUAL_CHARGE' : 'MANUAL_CREDIT';
      else if (entry.kind !== 'CHARGE') classification = 'INVALID_SOURCE_KIND';
      else if (claimCounts.get(entry.requestKey) !== 1) classification = 'DUPLICATE_SERVICE_CLAIM';
      else if (!source) classification = 'SOURCE_MISSING';
      else if (source.reservationId !== entry.account.reservationId || source.unitId !== entry.account.reservation.unitId)
        classification = 'SOURCE_STAY_MISMATCH';
      else if (source.status !== 'COMPLETED' || !source.completedAt) classification = 'SOURCE_NOT_COMPLETED';
      else if (source.completedAt.getTime() > entry.createdAt.getTime()) classification = 'SOURCE_CHARGED_TOO_EARLY';
      else classification = 'VERIFIED_SERVICE';
      return {
        id: entry.id, reservationId: entry.account.reservationId,
        guestName: entry.account.reservation.guestName, room: entry.account.reservation.unit.code,
        reservationStatus: entry.account.reservation.status, currency: entry.account.currency,
        kind: entry.kind, amount: entry.amount.toFixed(2), description: entry.description,
        createdAt: entry.createdAt, createdByUserId: entry.createdByUserId,
        classification, sourceId,
      };
    });
    // Reconcile newly completed requests against ALL-TIME entries, not just
    // entry timestamps within the selected report window.
    const linkedByKey = new Map<string, typeof claims>();
    for (const charge of claims) {
      const values = linkedByKey.get(charge.requestKey) || [];
      values.push(charge); linkedByKey.set(charge.requestKey, values);
    }
    const completedServices = completedBatch.map(service => {
      const candidates = linkedByKey.get(SERVICE_SOURCE_PREFIX + service.id) || [];
      const correct = candidates.filter(item => item.kind === 'CHARGE' && item.amount.isFinite() && item.amount.gt(0) && item.account.currency === item.account.reservation.currency && item.account.reservationId === service.reservationId && item.account.reservation.unitId === service.unitId && !!service.completedAt && item.createdAt >= service.completedAt);
      return {
        id: service.id, reservationId: service.reservationId, category: service.category,
        description: service.description, completedAt: service.completedAt,
        linkedEntryId: correct.length === 1 && candidates.length === 1 ? correct[0].id : null,
        linkState: candidates.length > 1 || (candidates.length && !correct.length) ? 'REVIEW_SOURCE_LINK' as const
          : correct.length === 1 ? 'LINKED' as const : 'NOT_CHARGED' as const,
      };
    });
    const issues = entries.filter(entry => !['VERIFIED_SERVICE', 'MANUAL_CHARGE', 'MANUAL_CREDIT'].includes(entry.classification));
    const sums = new Map<string, { currency: string; charges: Prisma.Decimal; credits: Prisma.Decimal; count: number }>();
    const reviewedIds = new Set(issues.map(entry => entry.id));
    for (const entry of entryBatch) {
      if (reviewedIds.has(entry.id)) continue;
      const currency = entry.account.currency;
      let row = sums.get(currency);
      if (!row) { row = { currency, charges: ZERO(), credits: ZERO(), count: 0 }; sums.set(currency, row); }
      if (entry.kind === 'CHARGE') row.charges = row.charges.plus(entry.amount);
      else row.credits = row.credits.plus(entry.amount);
      row.count += 1;
    }
    return {
      property, period: { from, toExclusive: to, days },
      counts: { entries: entries.length, verifiedServiceCharges: entries.filter(entry => entry.classification === 'VERIFIED_SERVICE').length,
        manualCharges: entries.filter(entry => entry.classification === 'MANUAL_CHARGE').length,
        manualCredits: entries.filter(entry => entry.classification === 'MANUAL_CREDIT').length,
        reviewRequired: issues.length,
        completedServices: completedServices.length,
        completedUncharged: completedServices.filter(service => service.linkState === 'NOT_CHARGED').length,
        completedLinkReview: completedServices.filter(service => service.linkState === 'REVIEW_SOURCE_LINK').length,
        roomPosLinks: roomPosLinks,
      },
      currencies: [...sums.values()].sort((a,b) => a.currency.localeCompare(b.currency)).map(row => ({
        currency: row.currency, entries: row.count, charges: row.charges.toFixed(2),
        credits: row.credits.toFixed(2), netAdjustment: row.charges.minus(row.credits).toFixed(2),
      })),
      entries, completedServices,
      notice: 'Read-only operating ledger reconciliation by UTC entry/completion date. Room-service POS links are activity only; no fiscal invoices, payments, settlements, taxes, or inventory changes are included. Uncharged completed services do not imply money owed. Currency totals exclude entries flagged for review.',
    };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
  }

  /** One completed service request -> at most one operational charge on its own stay. */
  async addGuestServiceCharge(user: Actor, propertyId: string, reservationId: string,
    serviceId: string, dto: AddGuestServiceChargeDto) {
    const businessId = this.tenant(user);
    if (!user.id) throw new ForbiddenException('Authenticated actor required');
    if (!/^[a-zA-Z0-9_-]{5,60}$/.test(serviceId)) throw new BadRequestException('Invalid guest service reference');
    const requestKey = SERVICE_SOURCE_PREFIX + serviceId;
    if (requestKey.length > 80) throw new BadRequestException('Guest service reference too long');
    const amount = new Prisma.Decimal(dto.amount);
    if (!amount.isFinite() || amount.lte(0)) throw new BadRequestException('Charge amount must be positive');
    return this.prisma.$transaction(async tx => {
      // Serialize with booking transitions and competing charge requests.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "AccommodationReservation"
        WHERE "id"=${reservationId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Reservation not found');
      const [current, property] = await Promise.all([
        tx.accommodationReservation.findFirst({
          where: { id: reservationId, businessId, propertyId }, select: { id: true, unitId: true, status: true, currency: true, estimatedTotal: true },
        }),
        tx.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true }, select: { id: true } }),
      ]);
      if (!property) throw new NotFoundException('Active hotel not found');
      if (!current || current.status !== 'CHECKED_IN') throw new ConflictException('Charges require the same currently checked-in guest stay');
      const sourceLocked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "AccommodationGuestServiceRequest"
        WHERE "id"=${serviceId} AND "businessId"=${businessId} AND "propertyId"=${propertyId}
          AND "reservationId"=${reservationId} AND "unitId"=${current.unitId} FOR UPDATE`;
      if (!sourceLocked.length) throw new NotFoundException('Guest service not found for this stay');
      const source = await tx.accommodationGuestServiceRequest.findFirst({
        where: { id: serviceId, businessId, propertyId, reservationId, unitId: current.unitId },
        select: { status: true, completedAt: true, category: true, description: true },
      });
      if (!source || source.status !== 'COMPLETED' || !source.completedAt) {
        throw new ConflictException('Only completed guest services for this stay may be charged');
      }
      const description = `Guest service (${source.category.replaceAll('_', ' ')}): ${source.description}`.slice(0, 200);
      const account = await tx.accommodationGuestAccount.upsert({
        where: { reservationId_businessId_propertyId: { reservationId, businessId, propertyId } }, create: { businessId, propertyId, reservationId, currency: current.currency },
        update: {}, include: { entries: { take: 501 } },
      });
      if (account.currency !== current.currency) throw new ConflictException('Guest account currency differs from reservation');
      const prior = await tx.accommodationGuestEntry.findFirst({
        where: { businessId, propertyId, accountId: account.id, requestKey },
      });
      if (prior) {
        if (prior.kind !== 'CHARGE' || prior.description !== description || prior.amount.toFixed(2) !== amount.toFixed(2)) {
          throw new ConflictException('Guest service already has a different operating charge; do not post again');
        }
        return prior; // Safe retry; deterministic key is still unique in the database.
      }
      const review = await this.reviewOperatingEntries(tx, businessId, propertyId, current, account);
      if (review.issues.length) throw new ConflictException('Existing operating account requires source reconciliation before new entries.');
      const conflictingClaim = await tx.accommodationGuestEntry.findFirst({ where: { businessId, propertyId, requestKey }, select: { id: true } });
      if (conflictingClaim) throw new ConflictException('Guest service already claimed by an operating account. Review source links.');
      try {
        return await tx.accommodationGuestEntry.create({ data: {
          businessId, propertyId, accountId: account.id, kind: 'CHARGE', amount,
          description, requestKey, createdByUserId: user.id,
        } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('Guest service charge already recorded; refresh the account');
        }
        throw error;
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  }
}

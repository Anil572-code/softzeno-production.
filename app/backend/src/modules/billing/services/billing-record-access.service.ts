import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentSource, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';

type BillingActor = { userId: string; role: string; businessId: string; activeOutletId?: string };
type AccessAction = 'read' | 'printOriginal' | 'reprint' | 'finalize' | 'adjust' | 'preview';
type Provenance = { dayIds: Set<string>; outletIds: Set<string> };

/**
 * Authorizes historical Billing reads/prints using record-owned outlet evidence.
 * Never authorizes from a client-supplied outlet header or request body.
 * Unknown and conflicting outlet provenance fail closed for non-owner staff.
 * The proven record outlet must also match the active outlet Work Context.
 * Tenant owners retain existing business-scoped access.
 */
@Injectable()
export class BillingRecordAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermission: StaffPermissionService,
  ) {}

  /**
   * These fiscal audit and CBMS list endpoints return BUSINESS-WIDE records,
   * including records whose outlet cannot be determined reliably.
   * An outlet-scoped staff permission does not confer business-wide visibility.
   * Only the tenant owner or staff explicitly permitted for EVERY outlet may read
   * these unfiltered lists. Missing active Work Context or outlet authority fails
   * closed, including for businesses without any outlet.
   */
  async requireBusinessWideFiscalAudit(actor: BillingActor): Promise<void> {
    if (actor.role === 'OWNER') return;

    const activeOutletId = String(actor.activeOutletId ?? '').trim();
    if (!activeOutletId) {
      throw new ForbiddenException('An active outlet Work Context is required for fiscal audit access');
    }
    const outlets = await this.prisma.outlet.findMany({
      where: { businessId: actor.businessId },
      select: { id: true },
    });
    if (!outlets.length || !outlets.some((outlet) => outlet.id === activeOutletId)) {
      throw new ForbiddenException('Fiscal audit outlet context is not valid for this business');
    }
    // Use the canonical StaffPermissionService for each outlet; it checks
    // active userOutletAccess assignments and explicit permissions.
    for (const outlet of outlets) {
      await this.staffPermission.require(
        actor,
        'ird.auditPayload.view',
        actor.businessId,
        outlet.id,
      );
    }
  }

  private start(): Provenance {
    return { dayIds: new Set<string>(), outletIds: new Set<string>() };
  }

  private addDay(provenance: Provenance, dayId: string | null | undefined) {
    if (dayId) provenance.dayIds.add(dayId);
  }

  private addOutlet(provenance: Provenance, outletId: string | null | undefined) {
    if (outletId) provenance.outletIds.add(outletId);
  }

  private async addOrder(
    businessId: string,
    orderId: string,
    provenance: Provenance,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, businessId },
      select: { businessDayId: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.addDay(provenance, order.businessDayId);
  }

  private async addInvoice(
    businessId: string,
    invoiceId: string,
    provenance: Provenance,
  ) {
    const invoice = await this.prisma.taxInvoice.findFirst({
      where: { id: invoiceId, businessId },
      select: { businessDayId: true, orderId: true },
    });
    if (!invoice) throw new NotFoundException('Tax invoice not found');
    this.addDay(provenance, invoice.businessDayId);
    await this.addOrder(businessId, invoice.orderId, provenance);
  }

  private async addPayment(
    businessId: string,
    paymentId: string,
    provenance: Provenance,
  ) {
    const payment = await this.prisma.paymentReceipt.findFirst({
      where: { businessId, id: paymentId },
      select: {
        outletId: true, businessDayId: true, orderId: true, taxInvoiceId: true,
      },
    });
    if (!payment) throw new NotFoundException('Payment receipt not found');
    this.addOutlet(provenance, payment.outletId);
    this.addDay(provenance, payment.businessDayId);
    if (payment.orderId) await this.addOrder(businessId, payment.orderId, provenance);
    if (payment.taxInvoiceId) await this.addInvoice(businessId, payment.taxInvoiceId, provenance);
  }

  private async addCreditNote(
    businessId: string,
    creditNoteId: string,
    provenance: Provenance,
  ) {
    const note = await this.prisma.creditNote.findFirst({
      where: { businessId, id: creditNoteId },
      select: { businessDayId: true, orderId: true, taxInvoiceId: true, paymentReceiptId: true },
    });
    if (!note) throw new NotFoundException('Credit note not found');
    this.addDay(provenance, note.businessDayId);
    if (note.orderId) await this.addOrder(businessId, note.orderId, provenance);
    await this.addInvoice(businessId, note.taxInvoiceId, provenance);
    if (note.paymentReceiptId) await this.addPayment(businessId, note.paymentReceiptId, provenance);
  }

  private async addSalesReturn(
    businessId: string,
    salesReturnId: string,
    provenance: Provenance,
  ) {
    const record = await this.prisma.salesReturn.findFirst({
      where: { businessId, id: salesReturnId },
      select: { businessDayId: true, orderId: true, taxInvoiceId: true, paymentReceiptId: true },
    });
    if (!record) throw new NotFoundException('Sales return not found');
    this.addDay(provenance, record.businessDayId);
    if (record.orderId) await this.addOrder(businessId, record.orderId, provenance);
    await this.addInvoice(businessId, record.taxInvoiceId, provenance);
    if (record.paymentReceiptId) await this.addPayment(businessId, record.paymentReceiptId, provenance);
  }

  private async resolveOutlet(businessId: string, provenance: Provenance) {
    const dayIds = [...provenance.dayIds];
    if (dayIds.length) {
      const days = await this.prisma.businessDay.findMany({
        where: { businessId, id: { in: dayIds } },
        select: { id: true, outletId: true },
      });
      if (days.length !== dayIds.length || days.some((day) => !day.outletId)) {
        throw new ForbiddenException('Record outlet cannot be verified');
      }
      for (const day of days) this.addOutlet(provenance, day.outletId);
    }
    if (provenance.outletIds.size !== 1) {
      throw new ForbiddenException('Record outlet is missing or inconsistent');
    }
    return [...provenance.outletIds][0];
  }

  private permissionKeys(action: AccessAction): string[] {
    if (action === 'preview') return ['pos.bill.finalize', 'pos.bill.settle', 'pos.bill.print'];
    if (action === 'adjust') return ['pos.bill.finalize', 'payments.refund'];
    if (action === 'finalize') return ['pos.bill.finalize'];
    if (action === 'reprint') return ['pos.bill.reprint'];
    if (action === 'printOriginal') return ['pos.bill.print'];
    return ['billArchive.view', 'pos.bill.reprint', 'pos.bill.print'];
  }

  private async authorize(actor: BillingActor, action: AccessAction, provenance: Provenance) {
    const outletId = await this.resolveOutlet(actor.businessId, provenance);
    const activeOutletId = String(actor.activeOutletId ?? '').trim();
    if (!activeOutletId) {
      throw new ForbiddenException('An active outlet Work Context is required for this record');
    }
    if (activeOutletId !== outletId) {
      throw new ForbiddenException('This record does not belong to the active outlet');
    }
    await this.staffPermission.requireAny(
      actor, this.permissionKeys(action), actor.businessId, outletId,
    );
  }

  async requireForInvoice(actor: BillingActor, invoiceId: string, action: AccessAction) {
    if (actor.role === 'OWNER') return;
    const provenance = this.start();
    await this.addInvoice(actor.businessId, invoiceId, provenance);
    await this.authorize(actor, action, provenance);
  }

  async requireForOrder(actor: BillingActor, orderId: string, action: AccessAction) {
    if (actor.role === 'OWNER') return;
    const provenance = this.start();
    await this.addOrder(actor.businessId, orderId, provenance);
    await this.authorize(actor, action, provenance);
  }

  async requireForCreditNote(actor: BillingActor, creditNoteId: string, action: AccessAction) {
    if (actor.role === 'OWNER') return;
    const provenance = this.start();
    await this.addCreditNote(actor.businessId, creditNoteId, provenance);
    await this.authorize(actor, action, provenance);
  }

  async requireForSalesReturn(actor: BillingActor, salesReturnId: string, action: AccessAction) {
    if (actor.role === 'OWNER') return;
    const provenance = this.start();
    await this.addSalesReturn(actor.businessId, salesReturnId, provenance);
    await this.authorize(actor, action, provenance);
  }

  async requireForDocument(actor: BillingActor, documentId: string, action: AccessAction) {
    if (actor.role === 'OWNER') return;
    const document = await this.prisma.printableDocument.findFirst({
      where: { businessId: actor.businessId, id: documentId },
      select: {
        businessDayId: true, orderId: true, taxInvoiceId: true,
        paymentReceiptId: true, creditNoteId: true, salesReturnId: true,
      },
    });
    if (!document) throw new NotFoundException('Printable document not found');
    const provenance = this.start();
    this.addDay(provenance, document.businessDayId);
    if (document.orderId) await this.addOrder(actor.businessId, document.orderId, provenance);
    if (document.taxInvoiceId) await this.addInvoice(actor.businessId, document.taxInvoiceId, provenance);
    if (document.paymentReceiptId) await this.addPayment(actor.businessId, document.paymentReceiptId, provenance);
    if (document.creditNoteId) await this.addCreditNote(actor.businessId, document.creditNoteId, provenance);
    if (document.salesReturnId) await this.addSalesReturn(actor.businessId, document.salesReturnId, provenance);
    await this.authorize(actor, action, provenance);
  }

  async requireForReceiptSource(
    actor: BillingActor,
    sourceReference: string,
    action: AccessAction,
  ) {
    if (actor.role === 'OWNER') return;
    const payments = await this.prisma.paymentReceipt.findMany({
      where: {
        businessId: actor.businessId,
        source: PaymentSource.PosInvoice,
        sourceReference,
        status: {
          notIn: [PaymentStatus.Voided, PaymentStatus.Refunded, PaymentStatus.Failed],
        },
      },
      select: { id: true },
    });
    if (!payments.length) throw new NotFoundException('Payment receipt not found');
    const provenance = this.start();
    for (const payment of payments) {
      await this.addPayment(actor.businessId, payment.id, provenance);
    }
    await this.authorize(actor, action, provenance);
  }
}

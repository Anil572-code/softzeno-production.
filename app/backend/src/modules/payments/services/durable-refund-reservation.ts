import { createHash } from 'node:crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma, PaymentMethod } from '@prisma/client';

// Staged candidate. Not a public API. Reservation is NOT money movement.
export type RefundReservationInput = {
  requestKey: string;
  reason: string;
  allocations: { paymentPartId: string; amount: string; cashSessionId?: string }[];
};
type Context = { businessId: string; outletId: string; userId: string; userName: string; paymentId: string };
type Authority = {
  lockOrder: (orderId: string) => Promise<void>;
  fiscalAllowance: (payment: { id: string; businessId: string; taxInvoiceId: string | null; source: 'PosInvoice' | 'TakeawayAdvance' }) => Promise<Prisma.Decimal>;
  legacyConsumed: (invoiceId: string) => Promise<Prisma.Decimal>;
};
const active = ['REQUESTED', 'NEEDS_RECONCILIATION', 'CONFIRMED'] as const;
const methods = new Set<string>(['Cash','QR','Card','DigitalPayment','BankTransfer','Cheque']);
function fail(code: string): never { throw new BadRequestException({ code, message: code }); }
function money(value: unknown, positive = false): bigint {
  const s = String(value ?? '');
  if (!/^\d{1,18}(?:\.\d{1,2})?$/.test(s)) fail('REFUND_INVALID_MONEY');
  const [whole, fraction = ''] = s.split('.');
  const n = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (positive && n <= 0n) fail('REFUND_NONPOSITIVE_AMOUNT');
  return n;
}
function decimal(n: bigint): string { return `${n / 100n}.${(n % 100n).toString().padStart(2,'0')}`; }
function key(value: unknown): string {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) fail('REFUND_INVALID_KEY');
  return value;
}
function normalize(input: RefundReservationInput) {
  const requestKey = key(input?.requestKey);
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 4 || reason.length > 500) fail('REFUND_INVALID_REASON');
  if (!Array.isArray(input?.allocations) || input.allocations.length < 1 || input.allocations.length > 100) fail('REFUND_INVALID_ALLOCATIONS');
  const seen = new Set<string>();
  const allocations = input.allocations.map(a => {
    if (!a || typeof a.amount !== 'string') fail('REFUND_INVALID_ALLOCATION');
    const paymentPartId = key(a.paymentPartId);
    if (seen.has(paymentPartId)) fail('REFUND_DUPLICATE_PART');
    seen.add(paymentPartId);
    return { paymentPartId, amount: decimal(money(a.amount, true)), cashSessionId: a.cashSessionId === undefined ? null : key(a.cashSessionId) };
  }).sort((a,b) => a.paymentPartId < b.paymentPartId ? -1 : a.paymentPartId > b.paymentPartId ? 1 : 0);
  return {requestKey, reason, allocations};
}

/** Must run in a SERIALIZABLE transaction, under the existing authorized outlet
 * and POS order lock. Do not expose until confirmation, legacy path exclusion,
 * cash and accounting consumers have passed integrated acceptance. */
export async function reserveDurableRefund(tx: Prisma.TransactionClient, ctx: Context, input: RefundReservationInput, authority: Authority) {
  const normalized = normalize(input);
  const requestHash = createHash('sha256').update(JSON.stringify({businessId:ctx.businessId,outletId:ctx.outletId,userId:ctx.userId,paymentId:ctx.paymentId,reason:normalized.reason,allocations:normalized.allocations})).digest('hex');
  const payment = await tx.paymentReceipt.findFirst({where:{id:ctx.paymentId,businessId:ctx.businessId,outletId:ctx.outletId},include:{parts:true}});
  if (!payment) throw new NotFoundException('Payment receipt not found');
  if (payment.source !== 'PosInvoice' || !payment.orderId || !payment.taxInvoiceId) fail('REFUND_FISCAL_LINK_REQUIRED');
  await authority.lockOrder(payment.orderId);
  const existing = await tx.paymentRefund.findUnique({where:{businessId_requestKey:{businessId:ctx.businessId,requestKey:normalized.requestKey}},include:{allocations:true}});
  if (existing) {
    if (existing.outletId !== ctx.outletId || existing.paymentReceiptId !== ctx.paymentId || existing.actorUserId !== ctx.userId || existing.requestHash !== requestHash) fail('REFUND_REQUEST_KEY_CONFLICT');
    return {refund:existing,replayed:true};
  }
  const order = await tx.order.findFirst({where:{id:payment.orderId,businessId:ctx.businessId,orderOrigin:'POS',tableId:{not:null},fulfillmentType:null,accommodationRoomOrder:{is:null},businessDay:{is:{businessId:ctx.businessId,outletId:ctx.outletId}}},select:{id:true}});
  if (!order) fail('REFUND_TABLE_POS_ONLY');
  // No mutation of existing receipt or historical legacy refund fields.
  if (!['Completed','PartiallySettled','Settled'].includes(payment.status) || payment.refundedAt || payment.refundedAmount !== null && money(payment.refundedAmount) !== 0n) fail('REFUND_LEGACY_OR_INELIGIBLE_RECEIPT');
  const invoice = await tx.taxInvoice.findFirst({where:{id:payment.taxInvoiceId,businessId:ctx.businessId,orderId:payment.orderId,status:'FINALIZED',businessDay:{is:{businessId:ctx.businessId,outletId:ctx.outletId}}},select:{id:true}});
  if (!invoice) fail('REFUND_INVOICE_SCOPE_INVALID');
  const days = await tx.businessDay.findMany({where:{businessId:ctx.businessId,outletId:ctx.outletId,status:'OPEN',closedAt:null},select:{id:true},take:2});
  if (days.length !== 1) fail('REFUND_OPEN_BUSINESS_DAY_REQUIRED');
  const businessDayId = days[0].id;
  const original = money(payment.amount,true);
  const parts = new Map(payment.parts.map(p => [p.id,{method:p.method,settlementStatus:p.settlementStatus,amount:money(p.amount,true),used:0n}]));
  if (!parts.size || parts.size !== payment.parts.length || [...parts.values()].some(p=>!methods.has(p.method)) || [...parts.values()].reduce((sum,p)=>sum+p.amount,0n)!==original) fail('REFUND_ORIGINAL_PARTS_INVALID');
  const prior = await tx.paymentRefund.findMany({where:{businessId:ctx.businessId,paymentReceipt:{is:{businessId:ctx.businessId,taxInvoiceId:invoice.id,source:{in:['PosInvoice','TakeawayAdvance']}}},state:{in:[...active]}},include:{allocations:true,paymentReceipt:{select:{id:true,outletId:true,orderId:true,amount:true,refundedAt:true,refundedAmount:true,parts:{select:{id:true,method:true,amount:true}}}}}});
  let priorInvoice = 0n, priorReceipt = 0n;
  const priorPartTotals = new Map<string,bigint>();
  const priorReceiptTotals = new Map<string,bigint>();
  for (const row of prior) {
    if (row.outletId !== ctx.outletId || row.paymentReceipt.outletId !== ctx.outletId || row.paymentReceipt.orderId !== payment.orderId || row.paymentReceipt.refundedAt || row.paymentReceipt.refundedAmount !== null && money(row.paymentReceipt.refundedAmount) !== 0n) fail('REFUND_PRIOR_SCOPE_OR_LEGACY_OVERLAP');
    const amount = money(row.amount,true);
    const seen = new Set<string>();
    let allocated = 0n;
    for (const a of row.allocations) {
      if (!a.paymentPartId || seen.has(a.paymentPartId) || !methods.has(a.method)) fail('REFUND_PRIOR_ALLOCATION_INVALID');
      seen.add(a.paymentPartId);
      const n = money(a.amount,true); allocated += n;
      const originalPart = row.paymentReceipt.parts.find(p=>p.id===a.paymentPartId);
      if (!originalPart || originalPart.method !== a.method) fail('REFUND_PRIOR_ALLOCATION_INVALID');
      const priorPartKey = `${row.paymentReceiptId}:${a.paymentPartId}`;
      const priorPartTotal = (priorPartTotals.get(priorPartKey) ?? 0n) + n;
      if (priorPartTotal > money(originalPart.amount,true)) fail('REFUND_PRIOR_PART_LIMIT_EXCEEDED');
      priorPartTotals.set(priorPartKey,priorPartTotal);
      if (row.paymentReceiptId === payment.id) {
        const part = parts.get(a.paymentPartId);
        if (!part || part.method !== a.method) fail('REFUND_PRIOR_ALLOCATION_INVALID');
        part.used += n;
      }
    }
    if (allocated !== amount || amount > money(row.paymentReceipt.amount,true)) fail('REFUND_PRIOR_TOTAL_INVALID');
    const priorReceiptTotal = (priorReceiptTotals.get(row.paymentReceiptId) ?? 0n) + amount;
    if (priorReceiptTotal > money(row.paymentReceipt.amount,true)) fail('REFUND_PRIOR_RECEIPT_LIMIT_EXCEEDED');
    priorReceiptTotals.set(row.paymentReceiptId,priorReceiptTotal);
    priorInvoice += amount;
    if (row.paymentReceiptId === payment.id) priorReceipt += amount;
  }
  const issued = money(await authority.fiscalAllowance({...payment,source:payment.source}));
  const legacy = money(await authority.legacyConsumed(invoice.id));
  if (priorReceipt > original || priorInvoice + legacy > issued || [...parts.values()].some(p=>p.used>p.amount)) fail('REFUND_HISTORICAL_LIMIT_EXCEEDED');
  let requested = 0n;
  const allocations: {allocationKey:string;paymentPartId:string;method:PaymentMethod;amount:string;cashSessionId:string|null}[] = [];
  for (const a of normalized.allocations) {
    const part = parts.get(a.paymentPartId);
    if (!part) fail('REFUND_PART_NOT_ON_RECEIPT');
    const amount = money(a.amount,true);
    if (amount > part.amount - part.used) fail('REFUND_PART_LIMIT_EXCEEDED');
    if (part.method === 'Cash') {
      if (!a.cashSessionId) fail('REFUND_CASH_SESSION_REQUIRED');
      const session = await tx.cashSession.findFirst({where:{id:a.cashSessionId,businessId:ctx.businessId,outletId:ctx.outletId,businessDayId,status:'Open',closedAt:null},select:{id:true}});
      if (!session) fail('REFUND_CASH_SESSION_NOT_OPEN_IN_OUTLET');
    } else {
      if (a.cashSessionId) fail('REFUND_NONCASH_SESSION_INVALID');
      if (part.settlementStatus !== 'Settled' && !(part.method === 'BankTransfer' && part.settlementStatus === 'NotRequired')) fail('REFUND_PROCESSOR_RECONCILIATION_REQUIRED');
    }
    requested += amount;
    allocations.push({allocationKey:a.paymentPartId,paymentPartId:a.paymentPartId,method:part.method,amount:a.amount,cashSessionId:a.cashSessionId});
  }
  if (requested > original-priorReceipt) fail('REFUND_RECEIPT_LIMIT_EXCEEDED');
  if (requested > issued-legacy-priorInvoice) fail('REFUND_INVOICE_LIMIT_EXCEEDED');
  const refund = await tx.paymentRefund.create({data:{businessId:ctx.businessId,outletId:ctx.outletId,businessDayId,paymentReceiptId:payment.id,requestKey:normalized.requestKey,requestHash,reason:normalized.reason,actorUserId:ctx.userId,actorName:ctx.userName,currency:'NPR',amount:decimal(requested),state:'REQUESTED',allocations:{create:allocations}},include:{allocations:true}});
  return {refund,replayed:false};
}

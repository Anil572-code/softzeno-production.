import type { Prisma } from '@prisma/client';

// Lifetime receipt position is not cash flow, fiscal revenue, or refundable authority.
// Read only confirmed durable refunds. Do not expose internal refund references to viewers.
export const receiptRefundPositionSelect = {
  where: { state: 'CONFIRMED' },
  select: {
    id: true, businessId: true, outletId: true, paymentReceiptId: true,
    currency: true, amount: true, state: true, confirmedAt: true,
    allocations: { select: { id: true, paymentPartId: true, method: true, amount: true, confirmedAt: true, confirmationReference: true } },
  },
} as const satisfies NonNullable<Exclude<Prisma.PaymentReceiptInclude["refundTransactions"], boolean>>;

type PositionRow = {
  id: string; businessId: string; outletId: string | null; status: string; amount: unknown;
  refundedAt: Date | null; refundedAmount: unknown;
  parts: {id: string; method: string; amount: unknown}[];
  refundTransactions: { id: string; businessId: string; outletId: string; paymentReceiptId: string; currency: string; amount: unknown; state: string; confirmedAt: Date | null;
    allocations: {id: string; paymentPartId: string | null; method: string; amount: unknown; confirmedAt: Date | null; confirmationReference: string | null}[] }[];
};
const active = new Set(['Completed','PartiallySettled','Settled','Refunded']);
const methods = new Set(['Cash','QR','Card','DigitalPayment','BankTransfer','Cheque']);
function minor(value: unknown): bigint {
  const s = String(value ?? '');
  if (!/^\d{1,18}(?:\.\d{1,2})?$/.test(s)) throw new Error('INVALID_MONEY');
  const [whole, fraction = ''] = s.split('.');
  return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
}
const decimal = (n: bigint) => `${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
const validDate = (v: Date | null) => v instanceof Date && Number.isFinite(+v);
const unavailable = (basis: 'NOT_ACTIVE' | 'REVIEW_REQUIRED') => ({lifetimeRefundBasis:basis,lifetimeRefundedAmount:null,lifetimeNetReceiptAmount:null});
export function receiptRefundPosition(row: PositionRow) {
  try {
    if (!row.id || !row.businessId || !Array.isArray(row.refundTransactions)) throw new Error('INVALID_RECEIPT');
    const gross = minor(row.amount), legacy = row.refundedAmount == null ? 0n : minor(row.refundedAmount);
    if (!active.has(row.status)) {
      if (legacy || row.refundedAt || row.refundTransactions.length) throw new Error('INVALID_INACTIVE_RECEIPT');
      return unavailable('NOT_ACTIVE');
    }
    let refunded = 0n;
    let basis: 'NO_RECORDED_REFUND' | 'LEGACY_RECORDED' | 'DURABLE_CONFIRMED' = 'NO_RECORDED_REFUND';
    if (row.status === 'Refunded' || legacy || row.refundedAt) {
      if (row.status !== 'Refunded' || !validDate(row.refundedAt) || legacy <= 0n || legacy > gross || row.refundTransactions.length) throw new Error('LEGACY_CONFLICT');
      refunded = legacy; basis = 'LEGACY_RECORDED';
    } else if (row.refundTransactions.length) {
      if (!row.outletId || !row.parts.length) throw new Error('NO_ORIGINAL_PARTS');
      const parts = new Map<string,{method:string;limit:bigint;used:bigint}>();
      let partTotal = 0n;
      for (const p of row.parts) {
        const limit = minor(p.amount);
        if (!p.id || parts.has(p.id) || limit <= 0n) throw new Error('INVALID_ORIGINAL_PART');
        parts.set(p.id,{method:p.method,limit,used:0n});partTotal+=limit;
      }
      if (partTotal !== gross) throw new Error('ORIGINAL_TOTAL_MISMATCH');
      const refunds = new Set<string>(), allocations = new Set<string>();
      for (const r of row.refundTransactions) {
        if (!r.id || refunds.has(r.id) || r.paymentReceiptId !== row.id || r.businessId !== row.businessId || r.outletId !== row.outletId || r.currency !== 'NPR' || r.state !== 'CONFIRMED' || !validDate(r.confirmedAt)) throw new Error('INVALID_REFUND');
        refunds.add(r.id); let total=0n; const partIds = new Set<string>();
        for (const a of r.allocations) {
          const p = a.paymentPartId ? parts.get(a.paymentPartId) : undefined;
          const n = minor(a.amount);
          if (!a.id || allocations.has(a.id) || !p || !a.paymentPartId || partIds.has(a.paymentPartId) || p.method !== a.method || !methods.has(a.method) || n <= 0n || !validDate(a.confirmedAt) || +a.confirmedAt! !== +r.confirmedAt! || !a.confirmationReference?.trim()) throw new Error('INVALID_ALLOCATION');
          allocations.add(a.id);partIds.add(a.paymentPartId);p.used+=n;total+=n;
          if (p.used > p.limit) throw new Error('PART_LIMIT');
        }
        if (total <= 0n || total !== minor(r.amount)) throw new Error('REFUND_TOTAL_MISMATCH');
        refunded+=total;
      }
      basis = 'DURABLE_CONFIRMED';
    }
    if (refunded > gross) throw new Error('RECEIPT_LIMIT');
    return {lifetimeRefundBasis:basis,lifetimeRefundedAmount:decimal(refunded),lifetimeNetReceiptAmount:decimal(gross-refunded)};
  } catch { return unavailable('REVIEW_REQUIRED'); }
}
export function receiptRefundPositionSummary(rows: PositionRow[]) {
  let refunded=0n,net=0n,reviewCount=0,excludedCount=0,recordCount=0;
  const seen=new Set<string>();
  for(const row of rows){
    if(seen.has(row.id)){reviewCount++;continue;} seen.add(row.id);
    const p=receiptRefundPosition(row);
    if(p.lifetimeRefundBasis==='NOT_ACTIVE'){excludedCount++;continue;}
    if(p.lifetimeRefundedAmount===null||p.lifetimeNetReceiptAmount===null){reviewCount++;continue;}
    refunded+=minor(p.lifetimeRefundedAmount);net+=minor(p.lifetimeNetReceiptAmount);recordCount++;
  }
  return {basis:'FILTERED_RECEIPT_LIFETIME' as const,recordCount,reviewCount,excludedCount,refundedAmount:reviewCount?null:decimal(refunded),netReceiptAmount:reviewCount?null:decimal(net)};
}

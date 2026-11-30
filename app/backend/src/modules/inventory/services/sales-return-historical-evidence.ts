import { Prisma } from '@prisma/client';
import { inventoryTotalCost } from '../../../common/utils/inventory-costing.util';
import { readSealedFulfillment } from './sealed-merchandise-provenance';

// Evidence only: this module must never post inventory or Finance effects.
// A whole movement can be attributed to an invoice line only when every
// reservation consuming that movement belongs to that exact order line.
type Context = { businessId: string; outletId: string; invoiceId: string; orderId: string; orderItemId: string | null; menuItemId: string | null; invoiceItemCountForOrderLine: number; invoiceItemId?: string };
const sum = (values: Prisma.Decimal[]) => values.reduce((total, value) => total.plus(value), new Prisma.Decimal(0));
const paisa = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const CAP = 100;

export async function inspectHistoricalReturnEvidence(tx: Prisma.TransactionClient, ctx: Context) {
  const { businessId, outletId, invoiceId, orderId, orderItemId, menuItemId } = ctx;
  const blockers = new Set<string>(['HISTORICAL_SEALED_MERCHANDISE_IDENTITY_NOT_ESTABLISHED', 'PARTIAL_COGS_POSTING_CONTRACT_NOT_ESTABLISHED']);
  const stock = [] as Array<{ movementId: string; documentId: string; itemId: string; locationId: string; stockUnitId: string; quantity: string; historicalCost: string; allocations: Array<{ batchId: string; quantity: string; historicalUnitCost: string; historicalCost: string }> }>;
  const finance = [] as Array<{ documentId: string; state: string; accountingEventId: string | null; journalId: string | null }>;
  let sealedFulfillment: Awaited<ReturnType<typeof readSealedFulfillment>> = null;
  function result() { return { version: 1, mode: 'EVIDENCE_ONLY', stockRestorationEnabled: false, financePostingEnabled: false, blockers: [...blockers].sort(), exclusiveHistoricalMovements: stock, originalFinancePosting: finance, sealedFulfillment }; }
  if (!orderItemId || !menuItemId || ctx.invoiceItemCountForOrderLine !== 1) { blockers.add('INVOICE_LINE_PROVENANCE_AMBIGUOUS'); return result(); }
  const reservations = await tx.inventoryStockReservation.findMany({ where: { businessId, orderId, orderItemId, status: 'CONSUMED' }, take: CAP+1, orderBy: { id: 'asc' } });
  if (!reservations.length || reservations.length > CAP) { blockers.add(reservations.length ? 'HISTORICAL_EVIDENCE_LIMIT' : 'NO_CONSUMED_RESERVATIONS'); return result(); }
  if (reservations.some(r => !r.consumedMovementId || r.menuItemId !== menuItemId)) blockers.add('RESERVATION_LINKAGE_INCOMPLETE');
  const movementIds = [...new Set(reservations.flatMap(r => r.consumedMovementId ? [r.consumedMovementId] : []))];
  const docs = new Set<string>();
  for (const movementId of movementIds) {
    const movement = await tx.inventoryStockMovement.findFirst({ where: { id: movementId, businessId, referenceType: 'FINAL_TAX_INVOICE_RECIPE_CONSUMPTION', referenceId: invoiceId, location: { businessId, outletId }, item: { businessId } }, include: { reversalMovement: { select: { id: true } }, stockUnit: { select: { businessId: true } }, documentLine: { include: { document: true } }, batchAllocations: { take: CAP+1, orderBy: { batchId: 'asc' }, include: { batch: { select: { businessId: true, itemId: true, locationId: true } } } } } });
    if (!movement || !movement.documentLine || !movement.locationId || !movement.stockUnitId || movement.stockUnit?.businessId !== businessId || movement.movementKind !== 'CONSUMPTION' || movement.actionType !== 'SALE_CONSUMPTION' || movement.reversalOfMovementId || movement.reversalMovement) { blockers.add('MOVEMENT_PROVENANCE_INVALID'); continue; }
    const line = movement.documentLine; const doc = line.document;
    if (line.businessId !== businessId || line.itemId !== movement.itemId || line.sourceLocationId !== movement.locationId || line.stockUnitId !== movement.stockUnitId || !line.stockQuantity.eq(movement.quantity) || !line.totalCost.eq(movement.totalCost) || doc.businessId !== businessId || (doc.outletId !== null && doc.outletId !== outletId) || doc.status !== 'POSTED' || doc.documentType !== 'CONSUMPTION' || doc.referenceType !== 'FINAL_TAX_INVOICE' || doc.referenceId !== invoiceId || doc.reversalOfDocumentId) { blockers.add('DOCUMENT_PROVENANCE_INVALID'); continue; }
    docs.add(doc.id);
    // Do not expose any other invoice line's identifiers or costs. Detect shared
    // movements across all reservations, even malformed cross-tenant references.
    const consumers = await tx.inventoryStockReservation.findMany({ where: { consumedMovementId: movementId }, take: CAP+1, select: { businessId: true, orderId: true, orderItemId: true, menuItemId: true, status: true, inventoryItemId: true, locationId: true, unitId: true, quantity: true } });
    if (consumers.length > CAP || consumers.length === 0 || consumers.some(r => r.businessId !== businessId || r.orderId !== orderId || r.orderItemId !== orderItemId || r.menuItemId !== menuItemId || r.status !== 'CONSUMED' || r.inventoryItemId !== movement.itemId || r.locationId !== movement.locationId || r.unitId !== movement.stockUnitId || !r.quantity.gt(0)) || !sum(consumers.map(r => r.quantity)).eq(movement.quantity)) { blockers.add('SHARED_OR_INCONSISTENT_MOVEMENT'); continue; }
    const a = movement.batchAllocations;
    if (!movement.quantity.gt(0) || !movement.unitCost.gt(0) || !movement.totalCost.gt(0)) { blockers.add('HISTORICAL_COST_INVALID'); continue; }
    if (a.length > CAP || a.some(x => x.batch.businessId !== businessId || x.batch.itemId !== movement.itemId || x.batch.locationId !== movement.locationId || !x.quantity.gt(0) || !x.unitCost.gt(0) || !inventoryTotalCost(x.quantity,x.unitCost).eq(x.totalCost)) || (a.length ? !sum(a.map(x=>x.quantity)).eq(movement.quantity) || !sum(a.map(x=>x.totalCost)).eq(movement.totalCost) || (movement.batchId !== null && (a.length !== 1 || a[0].batchId !== movement.batchId)) : movement.batchId !== null || !inventoryTotalCost(movement.quantity,movement.unitCost).eq(movement.totalCost))) { blockers.add('HISTORICAL_BATCH_OR_VALUATION_INCONSISTENT'); continue; }
    if (a.length > 1) blockers.add('PARTIAL_LOT_IDENTITY_NOT_PROVEN');
    stock.push({ movementId, documentId: doc.id, itemId: movement.itemId, locationId: movement.locationId, stockUnitId: movement.stockUnitId, quantity: movement.quantity.toString(), historicalCost: movement.totalCost.toString(), allocations: a.map(x => ({ batchId: x.batchId, quantity: x.quantity.toString(), historicalUnitCost: x.unitCost.toString(), historicalCost: x.totalCost.toString() })) });
  }
  for (const documentId of docs) {
    const handoff = await tx.inventoryFinanceHandoff.findFirst({ where: { businessId, inventoryStockDocumentId: documentId } });
    const entry = { documentId, state: 'MISSING_OR_UNPOSTED', accountingEventId: null as string | null, journalId: null as string | null };
    finance.push(entry);
    if (!handoff || handoff.status !== 'POSTED' || handoff.eventType !== 'INVENTORY_CONSUMPTION' || !handoff.eventId || !handoff.acceptedAccountingEventId || !handoff.postedJournalId) { blockers.add('ORIGINAL_FINANCE_POSTING_NOT_ESTABLISHED'); continue; }
    const event = await tx.accountingEvent.findFirst({ where: { id: handoff.acceptedAccountingEventId, businessId, eventId: handoff.eventId, eventType: 'INVENTORY_CONSUMPTION', sourceModule: 'INVENTORY', sourceDocumentType: { in: ['InventoryStockDocument','INVENTORYSTOCKDOCUMENT'] }, sourceDocumentId: documentId, status: 'POSTED', currency: 'NPR', reversesEventId: null, reversalEvent: null }, include: { journal: { include: { reversalJournal: { select: { id: true } }, lines: { take: CAP+1, include: { account: { select: { businessId: true } } } } } } } });
    const lines = await tx.inventoryStockDocumentLine.findMany({ where: { businessId, documentId }, take: CAP+1, select: { totalCost: true, sourceLocation: { select: { businessId: true, outletId: true } } } });
    const j = event?.journal;
    // This confirms original posted totals and linkage only; it does not authorize
    // a partial COGS reversal or infer account mappings from today's item section.
    if (!event || (event.outletId !== null && event.outletId !== outletId) || !j || j.id !== handoff.postedJournalId || j.businessId !== businessId || j.status !== 'POSTED' || j.currency !== 'NPR' || j.reversalOfJournalId || j.reversalJournal || !lines.length || lines.length > CAP || lines.some(l => l.sourceLocation?.businessId !== businessId || l.sourceLocation.outletId !== outletId || !l.totalCost.gt(0)) || !j.lines.length || j.lines.length > CAP || j.lines.some(l => l.account.businessId !== businessId || l.debitAmount.lt(0) || l.creditAmount.lt(0) || (l.debitAmount.gt(0) && l.creditAmount.gt(0))) || !j.totalDebit.eq(j.totalCredit) || !sum(j.lines.map(l=>l.debitAmount)).eq(j.totalDebit) || !sum(j.lines.map(l=>l.creditAmount)).eq(j.totalCredit) || !j.totalDebit.eq(event.grossAmount) || !paisa(sum(lines.map(l=>l.totalCost))).eq(event.grossAmount)) { entry.state = 'LINK_OR_TOTAL_INCONSISTENT'; blockers.add('ORIGINAL_FINANCE_RECONCILIATION_REQUIRED'); continue; }
    entry.state = 'ORIGINAL_POSTING_LINK_AND_TOTALS_MATCH'; entry.accountingEventId = event.id; entry.journalId = j.id;
  }
  sealedFulfillment = await readSealedFulfillment(tx,ctx,stock);
  if (sealedFulfillment) {
    blockers.delete('HISTORICAL_SEALED_MERCHANDISE_IDENTITY_NOT_ESTABLISHED');
    blockers.add('PHYSICAL_SEAL_LOT_AND_RECEIVING_INSPECTION_REQUIRED');
  }
  return result();
}

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PlatformModuleKey, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { inspectHistoricalReturnEvidence } from './sales-return-historical-evidence';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';

// P4D-R2B-R1: classification of the physical outcome, not permission to restore stock.
// Original fiscal rows and historical consumption are read-only. Existing audit authority
// stores append-only observations. No quantity, value, COGS or Finance handoff is posted.
const ENTITY = 'SalesReturnPhysicalDisposition';
const ACTION = 'RECORDED_NO_STOCK_EFFECT';
const dispositions = ['FINANCIAL_ONLY', 'UNOPENED_MERCHANDISE', 'OPENED_PRODUCT', 'PREPARED_MEAL', 'DAMAGED', 'SPOILED', 'WASTE_DISPOSAL'] as const;
type Disposition = typeof dispositions[number];
type Input = { requestId: string; salesReturnItemId: string; quantity: number; disposition: Disposition; reason: string };
type Context = { businessId: string; outletId: string; userId: string; returnId: string };
const permissions = ['inventory.view', 'inventory.reversal.create'];
const deny = () => new ForbiddenException('Sales Return reconciliation is not authorized for this business and outlet.');
const invalid = (message: string) => new BadRequestException(message);
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value)) throw invalid('Invalid identifier.');
  return value;
}
export function normalizeReturnDisposition(value: unknown): Input {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid('A disposition object is required.');
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !['requestId','salesReturnItemId','quantity','disposition','reason'].includes(key))) throw invalid('Unsupported disposition field.');
  if (typeof row.quantity !== 'number' || !Number.isSafeInteger(row.quantity) || row.quantity < 1 || row.quantity > 2147483647) throw invalid('Quantity must be a positive whole number.');
  if (typeof row.disposition !== 'string' || !dispositions.includes(row.disposition as Disposition)) throw invalid('Unsupported return disposition.');
  if (typeof row.reason !== 'string' || row.reason.trim().length < 3 || row.reason.trim().length > 500) throw invalid('A reason of 3–500 characters is required.');
  return { requestId: id(row.requestId), salesReturnItemId: id(row.salesReturnItemId), quantity: row.quantity, disposition: row.disposition as Disposition, reason: row.reason.trim() };
}
function digest(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
export function returnDispositionOutcome(disposition: Disposition) {
  return disposition === 'UNOPENED_MERCHANDISE' ? 'HISTORICAL_STOCK_REVIEW_REQUIRED' : disposition === 'DAMAGED' || disposition === 'SPOILED' || disposition === 'WASTE_DISPOSAL' ? 'WASTE_DISPOSITION_RECORDED_NO_STOCK_EFFECT' : 'NO_STOCK_EFFECT';
}

// Called inside the same transaction used by the canonical document reversal.
// Even a generic Inventory reversal must not restore already consumed fiscal food.
export async function assertFiscalConsumptionReversalAllowed(tx: Prisma.TransactionClient, businessId: string, document: { documentType: string; referenceType: string | null; lines: Array<{ postedMovements: Array<{ id: string; referenceType: string | null; actionType: string }> }> }) {
  const movementRows = document.lines.flatMap(line => line.postedMovements);
  const protectedRefs = new Set(['FINAL_TAX_INVOICE','FINAL_TAX_INVOICE_RECIPE_CONSUMPTION','POS_SERVED_CANCELLATION','GOVERNED_SALES_RETURN_RESTORATION']);
  const blocked = protectedRefs.has(document.referenceType || '') || movementRows.some(row => protectedRefs.has(row.referenceType || '') || row.actionType === 'SALE_CONSUMPTION');
  const movementIds = movementRows.map(row => row.id);
  const consumed = !blocked && movementIds.length ? await tx.inventoryStockReservation.findFirst({ where: { businessId, consumedMovementId: { in: movementIds }, status: 'CONSUMED' }, select: { id: true } }) : null;
  if (blocked || consumed) throw new ConflictException({ code: 'INVENTORY_FISCAL_CONSUMPTION_REVERSAL_REQUIRES_RECONCILIATION', message: 'Fiscal or served-order consumption cannot be reversed by a generic stock document reversal. Use governed Sales Return reconciliation. No stock or Finance movement was created.' });
}
async function scope(tx: Prisma.TransactionClient, policy: SubscriptionPolicyService, ctx: Context, write: boolean) {
  const { businessId, outletId, userId, returnId } = ctx;
  [businessId, outletId, userId, returnId].forEach(id);
  if (write) {
    // Lock the invoice before the return; serialized per original invoice, including across returns.
    const keys = await tx.salesReturn.findFirst({ where: { id: returnId, businessId }, select: { taxInvoiceId: true } });
    if (!keys) throw new NotFoundException('Sales Return not found.');
    await tx.$queryRaw`SELECT id FROM "TaxInvoice" WHERE id = ${keys.taxInvoiceId} AND "businessId" = ${businessId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "SalesReturn" WHERE id = ${returnId} AND "businessId" = ${businessId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} AND "businessId" = ${businessId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "UserOutletAccess" WHERE "userId" = ${userId} AND "businessId" = ${businessId} AND "outletId" = ${outletId} FOR SHARE`;
  }
  const actor = await tx.user.findFirst({ where: { id: userId, businessId, status: 'ACTIVE' }, select: { id: true, role: true, name: true } });
  const outlet = await tx.outlet.findFirst({ where: { id: outletId, businessId, status: 'ACTIVE' }, select: { id: true } });
  if (!actor || !outlet) throw deny();
  if (actor.role !== 'OWNER') {
    const access = await tx.userOutletAccess.findFirst({ where: { businessId, userId, outletId, isActive: true }, select: { permissions: true, role: true } });
    if (!access || permissions.some(permission => !hasPermission(access.role === 'OWNER' ? ['*'] : access.permissions, permission))) throw deny();
  }
  await policy.assertModuleOperationalAccess(businessId, PlatformModuleKey.INVENTORY, outletId, tx);
  const saleReturn = await tx.salesReturn.findFirst({ where: { businessId, id: returnId }, include: { businessDay: { select: { businessId: true, outletId: true } }, items: { orderBy: { id: 'asc' } } } });
  if (!saleReturn) throw new NotFoundException('Sales Return not found.');
  const invoice = await tx.taxInvoice.findFirst({ where: { id: saleReturn.taxInvoiceId, businessId }, include: { businessDay: { select: { businessId: true, outletId: true } }, items: { orderBy: { id: 'asc' } } } });
  if (!invoice || saleReturn.businessDay?.businessId !== businessId || saleReturn.businessDay.outletId !== outletId || invoice.businessDay?.businessId !== businessId || invoice.businessDay.outletId !== outletId) throw deny();
  if (saleReturn.status !== 'ISSUED' || invoice.status !== 'FINALIZED' || saleReturn.orderId !== invoice.orderId || saleReturn.fiscalYearId !== invoice.fiscalYearId || saleReturn.inventoryReturned || saleReturn.items.some(line => line.returnToStock)) throw new ConflictException('The issued financial-only return and original finalized invoice must be intact. Existing physical-return evidence requires manual reconciliation.');
  return { saleReturn, invoice, actor };
}
function metadata(row: { metadata: Prisma.JsonValue | null }) {
  if (!row.metadata || typeof row.metadata !== 'object' || Array.isArray(row.metadata)) throw new ConflictException('Invalid historical disposition evidence. Review required.');
  const m = row.metadata as Prisma.JsonObject;
  if (m.schemaVersion !== 1 || typeof m.quantity !== 'number' || !Number.isSafeInteger(m.quantity) || m.quantity < 1 || typeof m.salesReturnId !== 'string' || typeof m.salesReturnItemId !== 'string' || typeof m.taxInvoiceId !== 'string') throw new ConflictException('Invalid historical disposition evidence. Review required.');
  return { ...m, quantity: m.quantity, salesReturnId: m.salesReturnId, salesReturnItemId: m.salesReturnItemId, taxInvoiceId: m.taxInvoiceId, fingerprint: m.fingerprint, disposition: m.disposition };
}
function linkedLine(saleReturn: Awaited<ReturnType<typeof scope>>['saleReturn'], invoice: Awaited<ReturnType<typeof scope>>['invoice'], lineId: string) {
  const line = saleReturn.items.find(item => item.id === lineId);
  if (!line || !line.taxInvoiceItemId) throw new ConflictException('Original invoice line linkage is missing. Review required.');
  const source = invoice.items.find(item => item.id === line.taxInvoiceItemId);
  if (!source || source.orderItemId !== line.orderItemId || source.menuItemId !== line.menuItemId || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > source.quantity) throw new ConflictException('Historical invoice line or quantity does not match the Sales Return.');
  return { line, source };
}
async function priorEvents(tx: Prisma.TransactionClient, ctx: Context, invoiceItemId: string) {
  const rows = await tx.inventoryAuditEvent.findMany({ where: { businessId: ctx.businessId, entityType: ENTITY, entityId: invoiceItemId, action: ACTION }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 2001 });
  if (rows.length > 2000 || rows.some(row => row.outletId !== ctx.outletId)) throw new ConflictException('Historical disposition evidence requires review.');
  return rows;
}
export async function readSalesReturnDisposition(tx: Prisma.TransactionClient, policy: SubscriptionPolicyService, businessId: string, outletId: string, userId: string, returnId: string) {
  const ctx = { businessId, outletId, userId, returnId };
  const { saleReturn, invoice } = await scope(tx, policy, ctx, false);
  if (saleReturn.items.length > 500) throw new ConflictException('Large return requires manual review.');
  const lines = [];
  for (const item of saleReturn.items) {
    const { line, source } = linkedLine(saleReturn, invoice, item.id);
    const events = (await priorEvents(tx, ctx, source.id)).map(row => ({ id: row.id, reason: row.reason, actorUserId: row.actorUserId, createdAt: row.createdAt, ...metadata(row) })).filter(row => row.salesReturnId === returnId && row.salesReturnItemId === line.id);
    const recorded = events.reduce((sum, row) => sum + row.quantity, 0);
    if (recorded > line.quantity) throw new ConflictException('Historical disposition quantity exceeds allowance.');
    const historicalReview = events.some(event => event.disposition === 'UNOPENED_MERCHANDISE') ? await inspectHistoricalReturnEvidence(tx, { businessId, outletId, invoiceId: invoice.id, orderId: invoice.orderId, orderItemId: source.orderItemId, menuItemId: source.menuItemId, invoiceItemCountForOrderLine: invoice.items.filter(i => i.orderItemId === source.orderItemId).length, invoiceItemId: source.id }) : null;
    lines.push({ historicalReview, salesReturnItemId: line.id, taxInvoiceItemId: source.id, itemName: line.itemName, quantity: line.quantity, recordedQuantity: recorded, remainingQuantity: line.quantity - recorded, events });
  }
  const restorations=await tx.inventoryAuditEvent.findMany({where:{businessId,outletId,entityType:'SalesReturnPhysicalRestoration',action:'STOCK_AND_FINANCE_POSTED',metadata:{path:['salesReturnId'],equals:returnId}},orderBy:{createdAt:'asc'},take:2001});
  if(restorations.length>2000)throw new ConflictException('Historical restoration evidence requires review.');
  return { salesReturnId: returnId, salesReturnCode: saleReturn.salesReturnCode, taxInvoiceId: invoice.id, stockRestorationEnabled: false, separateOwnerInspectionRequired: true, restorations:restorations.map(row=>({id:row.id,createdAt:row.createdAt,reason:row.reason,metadata:row.metadata})), lines };
}
export async function recordSalesReturnDisposition(tx: Prisma.TransactionClient, policy: SubscriptionPolicyService, businessId: string, outletId: string, userId: string, returnId: string, body: unknown) {
  const input = normalizeReturnDisposition(body);
  const ctx = { businessId, outletId, userId, returnId };
  const { saleReturn, invoice, actor } = await scope(tx, policy, ctx, true);
  const { line, source } = linkedLine(saleReturn, invoice, input.salesReturnItemId);
  const fingerprint = digest({ ...ctx, ...input });
  const eventId = 'srdisp_' + digest({ businessId, requestId: input.requestId });
  // The audit primary key provides a global per-business request identity.
  // Advisory lock serializes reuse of that identity across different invoices.
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${eventId}, 0))`;
  const existing = await tx.inventoryAuditEvent.findUnique({ where: { id: eventId } });
  if (existing) {
    if (existing.businessId !== businessId || existing.outletId !== outletId || existing.entityType !== ENTITY || existing.entityId !== source.id || existing.action !== ACTION || metadata(existing).fingerprint !== fingerprint) throw new ConflictException('Disposition request ID already used with different details.');
    return { eventId, replay: true, stockEffect: false, outcome: returnDispositionOutcome(input.disposition) };
  }
  const history = (await priorEvents(tx, ctx, source.id)).map(metadata);
  if (history.some(row => row.taxInvoiceId !== invoice.id)) throw new ConflictException('Historical disposition invoice mismatch.');
  const returnUsed = history.filter(row => row.salesReturnId === returnId && row.salesReturnItemId === line.id).reduce((sum, row) => sum + row.quantity, 0);
  const invoiceUsed = history.reduce((sum, row) => sum + row.quantity, 0);
  if (input.quantity > line.quantity - returnUsed || input.quantity > source.quantity - invoiceUsed) throw new ConflictException('Disposition exceeds remaining historical return quantity.');
  // Consumption is historical and may aggregate multiple order lines into one movement.
  // Capture reference evidence only; never allocate aggregate cost to a returned unit.
  const reservationRows = source.orderItemId ? await tx.inventoryStockReservation.findMany({ where: { businessId, orderId: invoice.orderId, orderItemId: source.orderItemId, status: 'CONSUMED' }, select: { id: true, inventoryItemId: true, locationId: true, unitId: true, quantity: true, consumedMovementId: true }, take: 501 }) : [];
  if (reservationRows.length > 500) throw new ConflictException('Historical consumption evidence requires manual review.');
  const movementIds = [...new Set(reservationRows.flatMap(row => row.consumedMovementId ? [row.consumedMovementId] : []))];
  const evidence = await tx.inventoryStockMovement.findMany({ where: { businessId, id: { in: movementIds }, referenceType: 'FINAL_TAX_INVOICE_RECIPE_CONSUMPTION', referenceId: invoice.id, location: { businessId, outletId } }, select: { id: true, batchId: true, stockUnitId: true, quantity: true, unitCost: true, totalCost: true, batchAllocations: { select: { batchId: true, quantity: true, unitCost: true, totalCost: true } } } });
  const outcome = returnDispositionOutcome(input.disposition);
  const historicalReview = input.disposition === 'UNOPENED_MERCHANDISE' ? await inspectHistoricalReturnEvidence(tx, { businessId, outletId, invoiceId: invoice.id, orderId: invoice.orderId, orderItemId: source.orderItemId, menuItemId: source.menuItemId, invoiceItemCountForOrderLine: invoice.items.filter(i => i.orderItemId === source.orderItemId).length, invoiceItemId: source.id }) : null;
  await tx.inventoryAuditEvent.create({ data: { id: eventId, businessId, outletId, entityType: ENTITY, entityId: source.id, action: ACTION, reason: input.reason, actorUserId: actor.id, actorName: actor.name, metadata: { schemaVersion: 1, fingerprint, requestId: input.requestId, salesReturnId: returnId, salesReturnItemId: line.id, taxInvoiceId: invoice.id, orderId: invoice.orderId, quantity: input.quantity, disposition: input.disposition, outcome, stockEffect: false, financeEffect: false, historicalReview, historicalEvidence: { reservationCount: reservationRows.length, movementCount: evidence.length, missingMovementCount: movementIds.length - evidence.length, movementIds: evidence.map(row => row.id), evidenceScope: 'AGGREGATE_CONSUMPTION_NOT_UNIT_RESTORATION_PROOF' } } } });
  return { eventId, replay: false, stockEffect: false, outcome };
}

// Owner attestation is an explicit operational control, not a claim that software
// can physically inspect merchandise. Only an already recorded unopened disposition
// can authorize a new, atomic receiving transaction.
export function normalizeRestoration(body: unknown) {
  if(!body || typeof body!=='object' || Array.isArray(body)) throw invalid('Inspection object required.');
  const x=body as Record<string,unknown>;
  if(Object.keys(x).some(k=>!['requestId','dispositionEventId','productCode','batchNo','expiryAtSale','sealIntact','safeStorageConfirmed','reason','inspectionReference'].includes(k)) || x.sealIntact!==true || x.safeStorageConfirmed!==true || typeof x.productCode!=='string' || !x.productCode.trim() || x.productCode.length>100 || typeof x.batchNo!=='string' || !x.batchNo.trim() || x.batchNo.length>120 || !(x.expiryAtSale===null || typeof x.expiryAtSale==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x.expiryAtSale)) || typeof x.reason!=='string' || x.reason.trim().length<10 || x.reason.length>500 || typeof x.inspectionReference!=='string' || x.inspectionReference.trim().length<3 || x.inspectionReference.length>120) throw invalid('Exact product, lot, expiry, intact seal, safe storage, inspection reference and reason required.');
  return {requestId:id(x.requestId),dispositionEventId:id(x.dispositionEventId),productCode:x.productCode,batchNo:x.batchNo,expiryAtSale:x.expiryAtSale,sealIntact:true,safeStorageConfirmed:true,reason:x.reason.trim(),inspectionReference:x.inspectionReference.trim()};
}
export async function restoreInspectedSalesReturn(tx: Prisma.TransactionClient, policy: SubscriptionPolicyService, ctx: Context, body: unknown, post: (proof:{itemId:string;locationId:string;stockUnitId:string;batchId:string;batchNo:string;expiryDate:Date|null;quantity:number;unitCost:Prisma.Decimal;originalDocumentId:string;dispositionId:string;reason:string;actorName:string})=>Promise<{documentId:string;movementId:string;journalId:string;accountingEventId:string}>) {
  const input=normalizeRestoration(body), {businessId,outletId,userId,returnId}=ctx;
  const {saleReturn,invoice,actor}=await scope(tx,policy,ctx,true);
  if(actor.role!=='OWNER')throw deny();
  const disposition=await tx.inventoryAuditEvent.findUnique({where:{id:input.dispositionEventId}});
  if(!disposition || disposition.businessId!==businessId || disposition.outletId!==outletId || disposition.entityType!==ENTITY || disposition.action!==ACTION)throw new NotFoundException('Return disposition not found.');
  const m=metadata(disposition);
  if(m.disposition!=='UNOPENED_MERCHANDISE' || m.salesReturnId!==returnId || m.taxInvoiceId!==invoice.id)throw new ConflictException('Only original unopened merchandise dispositions are eligible.');
  const {line,source}=linkedLine(saleReturn,invoice,m.salesReturnItemId);
  if(disposition.entityId!==source.id)throw new ConflictException('Disposition does not match invoice line.');
  const fingerprint=digest({...ctx,...input}); const eventId='srrestore_'+digest({businessId,dispositionId:disposition.id});
  const requestKey='srrestore_request_'+digest({businessId,requestId:input.requestId});
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${requestKey},0))`;
  const existing=await tx.inventoryAuditEvent.findUnique({where:{id:eventId}});
  const existingRequest=await tx.inventoryAuditEvent.findUnique({where:{id:requestKey}});
  if(existing || existingRequest){const meta=existing?.metadata as Prisma.JsonObject|undefined;if(!existing || !existingRequest || existing.businessId!==businessId || existing.outletId!==outletId || existing.entityId!==source.id || existing.action!=='STOCK_AND_FINANCE_POSTED' || meta?.fingerprint!==fingerprint || existingRequest.businessId!==businessId || existingRequest.entityId!==eventId)throw new ConflictException('Conflicting physical return retry.');return {eventId,replay:true,stockEffect:true,financeEffect:true,documentId:meta.documentId,movementId:meta.movementId,journalId:meta.journalId,accountingEventId:meta.accountingEventId};}
  const dispositionsForLine=(await priorEvents(tx,ctx,source.id)).map(metadata);
  if(dispositionsForLine.some(x=>x.taxInvoiceId!==invoice.id) || dispositionsForLine.reduce((n,x)=>n+x.quantity,0)>source.quantity || dispositionsForLine.filter(x=>x.salesReturnItemId===line.id&&x.salesReturnId===returnId).reduce((n,x)=>n+x.quantity,0)>line.quantity)throw new ConflictException('Return allowance is inconsistent.');
  const proof=await inspectHistoricalReturnEvidence(tx,{businessId,outletId,invoiceId:invoice.id,orderId:invoice.orderId,orderItemId:source.orderItemId,menuItemId:source.menuItemId,invoiceItemCountForOrderLine:invoice.items.filter(i=>i.orderItemId===source.orderItemId).length,invoiceItemId:source.id});
  const sealed=proof.sealedFulfillment as Prisma.JsonObject|null, movement=proof.exclusiveHistoricalMovements[0], allowed=new Set(['PARTIAL_COGS_POSTING_CONTRACT_NOT_ESTABLISHED','PHYSICAL_SEAL_LOT_AND_RECEIVING_INSPECTION_REQUIRED']);
  if(!sealed || !movement || proof.exclusiveHistoricalMovements.length!==1 || movement.allocations.length!==1 || proof.blockers.some(b=>!allowed.has(b)) || proof.originalFinancePosting.length!==1 || proof.originalFinancePosting[0].state!=='ORIGINAL_POSTING_LINK_AND_TOTALS_MATCH' || sealed.productCode!==input.productCode || sealed.batchNo!==input.batchNo || sealed.expiryAtSale!==input.expiryAtSale || typeof sealed.quantity!=='number' || sealed.quantity!==source.quantity || m.quantity>sealed.quantity)throw new ConflictException('Historical sealed product, batch and Finance proof is incomplete or mismatched.');
  const allocation=movement.allocations[0];const expiry=typeof sealed.expiryAtSale==='string'?new Date(sealed.expiryAtSale):null;
  if((sealed.expiryTracking===true&&!expiry)||(expiry&&(!Number.isFinite(expiry.getTime())||expiry.getTime()<=Date.now())))throw new ConflictException('Expired or unknown-expiry goods cannot be returned to sellable stock.');
  const receipt=await post({itemId:movement.itemId,locationId:movement.locationId,stockUnitId:movement.stockUnitId,batchId:allocation.batchId,batchNo:input.batchNo,expiryDate:expiry,quantity:m.quantity,unitCost:new Prisma.Decimal(allocation.historicalUnitCost),originalDocumentId:movement.documentId,dispositionId:disposition.id,reason:input.reason,actorName:actor.name});
  await tx.inventoryAuditEvent.create({data:{id:eventId,businessId,outletId,locationId:movement.locationId,entityType:'SalesReturnPhysicalRestoration',entityId:source.id,action:'STOCK_AND_FINANCE_POSTED',actorUserId:userId,actorName:actor.name,reason:input.reason,metadata:{schemaVersion:1,fingerprint,requestId:input.requestId,dispositionId:disposition.id,salesReturnId:returnId,salesReturnItemId:line.id,taxInvoiceId:invoice.id,quantity:m.quantity,productCode:input.productCode,batchNo:input.batchNo,expiryAtSale:input.expiryAtSale,inspectionReference:input.inspectionReference,sealIntact:true,safeStorageConfirmed:true,originalMovementId:movement.movementId,originalBatchId:allocation.batchId,originalDocumentId:movement.documentId,unitCost:allocation.historicalUnitCost,...receipt}}});
  await tx.inventoryAuditEvent.create({data:{id:requestKey,businessId,outletId,entityType:'SalesReturnRestorationRequest',entityId:eventId,action:'BOUND',actorUserId:userId,metadata:{schemaVersion:1,fingerprint}}});
  return {eventId,replay:false,stockEffect:true,financeEffect:true,...receipt};
}

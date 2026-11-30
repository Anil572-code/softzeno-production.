import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

// Attestation at approval, not a tax-deduction decision or a Finance instruction.
export type PurchaseStatutoryInput = {
  purchaseOrigin?: string;
  statutoryEvidenceReference?: string;
  customsDeclarationNumber?: string;
  customsDeclarationDate?: string;
  customsTaxableBase?: string;
  customsVatPaid?: string;
};
const D = Prisma.Decimal;
const fail = (message: string): never => { throw new BadRequestException(message); };
const dateKey = (value: unknown) => {
  const s = typeof value === 'string' ? value : '';
  const parsed = new Date(`${s}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== s) fail('Enter a valid customs declaration date (AD).');
  return s;
};
const reference = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 160 || /[\u0000-\u001f\u007f]/.test(value)) fail(`${label} is required (maximum 160 characters, no control characters).`);
  return (value as string).trim();
};
const amount = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) fail(`${label} must be an NPR amount with at most two decimal places.`);
  return new D(value as string).toFixed(2);
};
const present = (value: unknown) => value !== undefined && value !== null;
export function buildPurchaseStatutorySnapshot(input: PurchaseStatutoryInput, bill: any, actorUserId: string, approvedAt: Date, sourceVersion: number, evidenceRecordId?: string) {
  const extra = [input.statutoryEvidenceReference,input.customsDeclarationNumber,input.customsDeclarationDate,input.customsTaxableBase,input.customsVatPaid];
  if (!present(input.purchaseOrigin) && !extra.some(present)) return null; // historical/legacy workflow remains usable
  if (input.purchaseOrigin !== 'DOMESTIC' && input.purchaseOrigin !== 'DIRECT_IMPORT') fail('Choose domestic purchase or direct import.');
  if (!bill.vendorInvoiceNumber || !bill.id || !bill.businessId || !bill.supplierId || !actorUserId || !Number.isInteger(sourceVersion) || sourceVersion < 1) fail('Supplier invoice identity is required for statutory evidence.');
  const evidenceReference = reference(input.statutoryEvidenceReference,'Supporting document reference');
  if (!evidenceRecordId) fail('Link an existing active supplier bill document evidence record.');
  const invoiceDate = new Date(bill.invoiceDate).toISOString().slice(0,10);
  const recordedSupplierVat = new D(bill.taxAmount).toFixed(2);
  let customs: { declarationNumber: string; declarationDate: string; taxableBaseNpr: string; vatPaidNpr: string } | null = null;
  if (input.purchaseOrigin === 'DOMESTIC') {
    if (extra.slice(1).some(present)) fail('Customs fields are only for a direct import by this taxpayer.');
  } else {
    // Existing supplier payable/Finance path treats bill VAT as supplier input VAT.
    // Do not use it to recognize customs VAT or to alter posted tax eligibility.
    if (!new D(bill.taxAmount).eq(0)) fail('Direct imports with supplier-bill VAT require a separate customs/Finance reconciliation before approval. Do not move customs VAT into the supplier invoice.');
    const declarationDate = dateKey(input.customsDeclarationDate);
    if (declarationDate > approvedAt.toISOString().slice(0,10)) fail('Customs declaration date cannot be after approval.');
    const taxableBaseNpr = amount(input.customsTaxableBase,'Customs taxable base');
    const vatPaidNpr = amount(input.customsVatPaid,'Customs VAT paid');
    if (new D(vatPaidNpr).gt(0) && new D(taxableBaseNpr).eq(0)) fail('Positive customs VAT requires a positive customs taxable base.');
    customs = { declarationNumber: reference(input.customsDeclarationNumber,'Customs declaration number'), declarationDate, taxableBaseNpr, vatPaidNpr };
  }
  return { schemaVersion: 1, origin: input.purchaseOrigin, evidenceReference, evidenceRecordId, customs, supplierBillId: String(bill.id), businessId: String(bill.businessId), supplierId: String(bill.supplierId), outletId: bill.outletId ?? null, vendorInvoiceNumber: String(bill.vendorInvoiceNumber), invoiceDate, sourceVersion, approvedByUserId: actorUserId, approvedAt: approvedAt.toISOString(), recordedSupplierVat, inputVatEligibility: 'NOT_DETERMINED' as const, evidenceStatus: 'APPROVER_ATTESTED' as const };
}
export type PurchaseStatutorySnapshot = NonNullable<ReturnType<typeof buildPurchaseStatutorySnapshot>>;
export function readPurchaseStatutorySnapshot(bill: any, handoff: any): PurchaseStatutorySnapshot | null {
  const s = handoff?.payload?.metadataSnapshot?.purchaseStatutoryEvidence;
  if (!s || !bill.approvedAt || !bill.approvedByUserId) return null;
  try {
    const recreated = buildPurchaseStatutorySnapshot({purchaseOrigin:s.origin,statutoryEvidenceReference:s.evidenceReference,...(s.customs ? {customsDeclarationNumber:s.customs.declarationNumber,customsDeclarationDate:s.customs.declarationDate,customsTaxableBase:s.customs.taxableBaseNpr,customsVatPaid:s.customs.vatPaidNpr}: {})},bill,bill.approvedByUserId,new Date(bill.approvedAt),handoff.sourceVersion,s.evidenceRecordId);
    if (!recreated || handoff.sourceVersion !== bill.version || handoff.payload?.source?.sourceRevision !== handoff.sourceVersion) return null;
    // Compare only canonical fields, independent of PostgreSQL JSON key ordering.
    for (const key of Object.keys(recreated) as (keyof PurchaseStatutorySnapshot)[]) {
      if (key === 'customs') {
        if ((s.customs === null) !== (recreated.customs === null)) return null;
        if (recreated.customs) for (const k of Object.keys(recreated.customs) as (keyof NonNullable<PurchaseStatutorySnapshot['customs']>)[]) if (s.customs?.[k] !== recreated.customs[k]) return null;
      } else if (s[key] !== recreated[key]) return null;
    }
    return recreated;
  } catch { return null; }
}

// Called inside the existing locked bill approval transaction; the evidence row is resolved server-side.
export async function capturePurchaseStatutorySnapshot(tx: Prisma.TransactionClient, input: PurchaseStatutoryInput, bill: any, actorUserId: string, approvedAt: Date, sourceVersion: number) {
  if (!present(input.purchaseOrigin)) return buildPurchaseStatutorySnapshot(input,bill,actorUserId,approvedAt,sourceVersion);
  const ref = reference(input.statutoryEvidenceReference,'Supporting document reference');
  const matches = await tx.procurementDocumentEvidence.findMany({where:{businessId:bill.businessId,entityType:'SUPPLIER_BILL',entityId:bill.id,reference:ref,removedAt:null},select:{id:true},take:2});
  if (matches.length !== 1) fail('The supporting reference must match exactly one active evidence record on this supplier bill.');
  const snapshot = buildPurchaseStatutorySnapshot(input,bill,actorUserId,approvedAt,sourceVersion,matches[0].id);
  if (snapshot?.customs) {
    // One full declaration per business and date until allocation authority exists.
    // The approval transaction must see prior committed claims after taking the lock.
    const isolation = await tx.$queryRaw<Array<{level:string}>>(Prisma.sql`SELECT current_setting('transaction_isolation') AS level`);
    if (isolation[0]?.level !== 'read committed') throw new ConflictException('Customs evidence capture requires a read-committed approval transaction.');
    await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('softzeno.procurement.customs.claim'),hashtext(${bill.businessId}))::text AS "lockResult"`);
    const duplicates = await tx.$queryRaw<Array<{id:string}>>(Prisma.sql`
      SELECT "id" FROM "ProcurementFinanceHandoff"
      WHERE "businessId"=${bill.businessId} AND "supplierBillId"<>${bill.id}
      AND "payload" #>> '{metadataSnapshot,purchaseStatutoryEvidence,origin}' = 'DIRECT_IMPORT'
      AND lower(btrim("payload" #>> '{metadataSnapshot,purchaseStatutoryEvidence,customs,declarationNumber}')) = lower(btrim(${snapshot.customs.declarationNumber}))
      AND "payload" #>> '{metadataSnapshot,purchaseStatutoryEvidence,customs,declarationDate}' = ${snapshot.customs.declarationDate}
      LIMIT 1
    `);
    if (duplicates.length) throw new ConflictException('This customs declaration and date are already recorded for another supplier bill in this business. Split declarations require a governed allocation workflow.');
  }
  return snapshot;
}

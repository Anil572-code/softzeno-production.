import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FinancePostingRuleRegistryService } from '../../finance/services/finance-posting-rule-registry.service';
import { readPurchaseStatutorySnapshot } from './purchase-statutory-evidence';

// Read-only evidence projection. Never infer tax eligibility or import origin from a current vendor profile.
const D = Prisma.Decimal;
const text = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v.trim() : null;
const date = (v: Date | null | undefined) => v ? v.toISOString().slice(0, 10) : null;
const money = (v: any): Prisma.Decimal | null => {
  try { if (v === null || v === undefined || v === '') return null; const n = new D(v); return n.isFinite() && n.gte(0) && n.decimalPlaces() <= 2 ? n : null; } catch { return null; }
};
const fixed = (v: any) => money(v)?.toFixed(2) ?? null;
const equal = (a: any, b: any) => { const x = money(a), y = money(b); return x !== null && y !== null && x.eq(y); };
const add = (xs: any[]) => xs.reduce<Prisma.Decimal | null>((total, v) => { const n = money(v); return total !== null && n !== null ? total.add(n) : null; }, new D(0));
const limit = 1000;
export function registerPeriod(from: string, to: string) {
  const parse = (s: string) => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException('Enter valid AD dates (YYYY-MM-DD).'); const d = new Date(`${s}T00:00:00.000Z`); if (!Number.isFinite(d.getTime()) || date(d) !== s) throw new BadRequestException('Invalid calendar date.'); return d; };
  const start = parse(from), end = parse(to); const days = (end.getTime() - start.getTime()) / 86400000;
  if (days < 0 || days > 365) throw new BadRequestException('Choose an ordered period of at most 366 days.');
  return { gte: start, lt: new Date(end.getTime() + 86400000) };
}
// A GRNI/PPV journal may legitimately have debits and credits greater than invoice gross.
// Resolve the persisted accepted event through the canonical Finance rule, not the raw handoff.
// No current role map is used as evidence of historical account identity.
export function reconcilePurchaseJournal(doc: any, h: any, type: string, j: any): boolean {
  const p = h?.payload, e = j?.accountingEvent;
  const expectedKind = type === 'SUPPLIER_BILL' ? 'SUPPLIER_BILL_POSTED' : 'SUPPLIER_DEBIT_NOTE_POSTED';
  if (!j || !e || !p || !h.acceptedAccountingEventId || j.accountingEventId !== h.acceptedAccountingEventId || e.id !== h.acceptedAccountingEventId || e.businessId !== doc.businessId || e.eventId !== h.eventId || e.idempotencyKey !== h.idempotencyKey || e.eventType !== expectedKind || p.eventType !== expectedKind || e.sourceModule !== 'PROCUREMENT' || e.sourceDocumentType !== type || e.sourceDocumentId !== doc.id || e.status !== 'POSTED' || j.sourceModule !== 'PROCUREMENT' || j.sourceDocumentType !== type || j.sourceDocumentId !== doc.id || j.status !== 'POSTED' || !equal(e.grossAmount,p.totals?.grossAmount) || !equal(j.totalDebit,j.totalCredit)) return false;
  const lines: any[] = Array.isArray(j.lines) ? j.lines : [];
  if (!lines.length || lines.some(l => { const d=money(l.debitAmount), c=money(l.creditAmount); return !d || !c || (d.gt(0) === c.gt(0)); }) || !equal(add(lines.map(l=>l.debitAmount)),j.totalDebit) || !equal(add(lines.map(l=>l.creditAmount)),j.totalCredit)) return false;
  // Legacy records without a recorded posting-rule identity only support the old gross-total check.
  if (!j.postingRuleKey && j.postingRuleVersion == null) return equal(j.totalDebit,p.totals?.grossAmount);
  try {
    if (!equal(e.netAmount,p.totals?.netAmount) || !equal(e.inputVatAmount,p.totals?.inputVatAmount) || !equal(e.taxableAmount,p.totals?.taxableAmount) || !equal(e.nonTaxableAmount,p.totals?.nonTaxableAmount) || e.counterpartyKind !== 'SUPPLIER' || e.counterpartyEntityId !== doc.supplierId || e.counterpartyName !== (p.counterparty?.nameSnapshot ?? null) || e.counterpartyPanOrVat !== (p.counterparty?.panOrVatSnapshot ?? null) || e.sourceRevision !== (p.source?.sourceRevision ?? 1) || date(e.businessDate) !== p.dates?.businessDate || (e.outletId ?? null) !== (doc.outletId ?? null) || e.currency !== p.currency) return false;
    const plan = new FinancePostingRuleRegistryService().resolve(e);
    if (j.postingRuleKey !== plan.postingRuleKey || j.postingRuleVersion !== plan.postingRuleVersion || lines.length !== plan.lines.length) return false;
    const ordered = [...lines].sort((a,b)=>a.lineNumber-b.lineNumber);
    return plan.lines.every((l,i)=>ordered[i].lineNumber===i+1 && ordered[i].description===l.description.slice(0,500) && equal(ordered[i].debitAmount,l.side==='DEBIT'?l.amount:0) && equal(ordered[i].creditAmount,l.side==='CREDIT'?l.amount:0));
  } catch { return false; }
}
function journalReviewFields(h: any, journals: Map<string, any>, issues: string[]) {
  const j = journals.get(h?.postedJournalId);
  return { journalDebit: fixed(j?.totalDebit), journalCredit: fixed(j?.totalCredit), journalReconciliation: !j || issues.includes('POSTED_JOURNAL_NOT_RECONCILED') || issues.includes('MISSING_OR_INCONSISTENT_FINANCE_SNAPSHOT') || h?.status !== 'POSTED' ? 'NOT_RECONCILED' : j.postingRuleKey ? 'POSTED_RULE_AND_AMOUNTS_MATCH' : 'LEGACY_TOTALS_ONLY' };
}
function financeEvidence(doc: any, h: any, type: string, id: string, journals: Map<string, any>, issues: string[]) {
  const payload = h?.payload;
  if (!payload || h.businessId !== doc.businessId || payload.businessId !== doc.businessId || payload.source?.module !== 'PROCUREMENT' || payload.source?.documentType !== type || payload.source?.documentId !== id || payload.counterparty?.sourceEntityId !== doc.supplierId || (payload.dimensions?.outletId ?? null) !== (doc.outletId ?? null) || payload.eventId !== h.eventId || payload.idempotencyKey !== h.idempotencyKey) {
    issues.push('MISSING_OR_INCONSISTENT_FINANCE_SNAPSHOT'); return null;
  }
  if (h.status !== 'POSTED') issues.push('FINANCE_NOT_POSTED');
  const j = journals.get(h.postedJournalId);
  if (!reconcilePurchaseJournal(doc,h,type,j)) issues.push('POSTED_JOURNAL_NOT_RECONCILED');
  return payload;
}
function common(doc: any, p: any, h: any, issues: string[]) {
  const supplierName = text(p?.counterparty?.nameSnapshot), supplierPan = text(p?.counterparty?.panOrVatSnapshot);
  if (!supplierName) issues.push('MISSING_HISTORICAL_SUPPLIER_NAME');
  if (!supplierPan) issues.push('MISSING_HISTORICAL_SUPPLIER_PAN');
  const evidence = p ? readPurchaseStatutorySnapshot(doc,h) : null;
  if (!evidence) issues.push('PURCHASE_ORIGIN_NOT_ESTABLISHED');
  else if (evidence.origin === 'DIRECT_IMPORT') issues.push('IMPORT_CUSTOMS_ACCOUNTING_NOT_RECONCILED');
  return { supplierName, supplierPan, origin: evidence?.origin ?? 'UNVERIFIED', originEvidenceStatus: evidence?.evidenceStatus ?? 'MISSING', evidenceReference: evidence?.evidenceReference ?? null, customsDeclaration: evidence?.customs?.declarationNumber ?? null, customsDeclarationDate: evidence?.customs?.declarationDate ?? null, customsTaxableBase: evidence?.customs?.taxableBaseNpr ?? null, customsVatPaid: evidence?.customs?.vatPaidNpr ?? null, inputVatEligibility: 'NOT_DETERMINED', financeStatus: h?.status ?? 'MISSING', journalId: h?.postedJournalId ?? null, supplierId: doc.supplierId };
}
export function purchaseRegisterRow(b: any, journals: Map<string, any>) {
  const issues: string[] = []; const h = b.financeHandoff;
  const p = financeEvidence(b,h,'SUPPLIER_BILL',b.id,journals,issues);
  const commonFields = common(b,p,h,issues);
  if (!text(b.vendorInvoiceNumber) || p?.metadataSnapshot?.vendorInvoiceNumber !== b.vendorInvoiceNumber) issues.push('INVOICE_REFERENCE_NOT_RECONCILED');
  if (b.currency !== 'NPR' || p?.currency !== 'NPR') issues.push('CURRENCY_NOT_RECONCILED');
  if (p?.dates?.businessDate !== date(b.invoiceDate)) issues.push('INVOICE_DATE_NOT_RECONCILED');
  if (!equal(b.subtotal,p?.totals?.netAmount) || !equal(b.taxableAmount,p?.totals?.taxableAmount) || !equal(b.nonTaxableAmount,p?.totals?.nonTaxableAmount) || !equal(b.taxAmount,p?.totals?.inputVatAmount) || !equal(b.totalAmount,p?.totals?.grossAmount)) issues.push('BILL_FINANCE_TOTAL_MISMATCH');
  const lines: any[] = b.lines ?? []; const components: any[] = Array.isArray(p?.components) ? p.components : [];
  const sums = { exempt: new D(0), zero: new D(0), nonVat: new D(0), capitalBase: new D(0), capitalVat: new D(0), otherBase: new D(0), otherVat: new D(0) };
  let splitValid = lines.length > 0 && components.length === lines.length && new Set(components.map(c=>c?.metadata?.supplierBillLineId)).size === components.length;
  for (const l of lines) {
    const c = components.find(c=>c?.metadata?.supplierBillLineId===l.id); const net = money(l.netAmount), vat = money(l.taxAmount);
    if (!net || !vat || !c || !equal(net,c.amount) || !equal(l.grossAmount,c.metadata?.grossAmount) || !equal(l.grossAmount,net.add(vat)) || c.metadata?.procurementTaxTreatment !== l.taxTreatment || c.metadata?.purchaseClass !== l.purchaseClass || !['STOCK','NON_STOCK_EXPENSE','CAPITAL_ASSET'].includes(l.purchaseClass)) { splitValid = false; continue; }
    if (l.taxTreatment === 'STANDARD_VAT') { if (!equal(l.taxableAmount,net) || !equal(l.nonTaxableAmount,0)) splitValid=false; if (l.purchaseClass === 'CAPITAL_ASSET') { sums.capitalBase=sums.capitalBase.add(net); sums.capitalVat=sums.capitalVat.add(vat); } else { sums.otherBase=sums.otherBase.add(net); sums.otherVat=sums.otherVat.add(vat); } }
    else if(l.taxTreatment==='ZERO_RATED') { if(!vat.eq(0)||!equal(l.taxableAmount,net)||!equal(l.nonTaxableAmount,0))splitValid=false; sums.zero=sums.zero.add(net); } else { if (!vat.eq(0) || !equal(l.taxableAmount,0) || !equal(l.nonTaxableAmount,net)) splitValid=false; if(l.taxTreatment==='VAT_EXEMPT') sums.exempt=sums.exempt.add(net); else if(l.taxTreatment==='NON_VAT') sums.nonVat=sums.nonVat.add(net); else splitValid=false; }
  }
  if (!equal(add(lines.map(l=>l.netAmount)),b.subtotal) || !equal(add(lines.map(l=>l.taxableAmount)),b.taxableAmount) || !equal(add(lines.map(l=>l.nonTaxableAmount)),b.nonTaxableAmount) || !equal(add(lines.map(l=>l.taxAmount)),b.taxAmount) || !equal(add(lines.map(l=>l.grossAmount)),b.totalAmount)) splitValid=false;
  if (!splitValid) issues.push('BILL_LINE_CLASSIFICATION_NOT_RECONCILED');
  const domestic = splitValid && commonFields.origin === 'DOMESTIC' && issues.length === 0;
  return { domesticTaxableBase: domestic?sums.otherBase.toFixed(2):null, domesticRecordedVat:domestic?sums.otherVat.toFixed(2):null, domesticCapitalBase:domestic?sums.capitalBase.toFixed(2):null, domesticCapitalRecordedVat:domestic?sums.capitalVat.toFixed(2):null, id:b.id, outletId:b.outletId, date:date(b.invoiceDate), reference:b.vendorInvoiceNumber, internalReference:b.billNumber, documentType:b.documentType, ...commonFields, ...journalReviewFields(h,journals,issues), net:fixed(b.subtotal), vat:fixed(b.taxAmount), gross:fixed(b.totalAmount), taxable:fixed(b.taxableAmount), nonTaxable:fixed(b.nonTaxableAmount), ...Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,splitValid?v.toFixed(2):null])), issues, filingReady:false };
}
export function purchaseReturnRegisterRow(r: any, originals: Map<string, any>, journals: Map<string, any>) {
  const issues: string[]=[]; const h=r.financeHandoff;
  const hasCredit=!!r.supplierCreditDate && !!r.supplierCreditNoteNumber;
  const p=hasCredit?financeEvidence(r,h,'SUPPLIER_DEBIT_NOTE',r.id,journals,issues):null;
  if (!hasCredit) issues.push('PHYSICAL_RETURN_WITHOUT_RECORDED_CREDIT');
  if (r.status!=='POSTED' || r.resolutionStatus!=='RESOLVED' || r.resolution!=='SUPPLIER_CREDIT') issues.push('RETURN_NOT_RESOLVED_AS_CREDIT');
  if (hasCredit && (p?.metadataSnapshot?.supplierCreditNoteNumber!==r.supplierCreditNoteNumber || p?.dates?.businessDate!==date(r.supplierCreditDate) || p?.currency!=='NPR' || !equal(p?.totals?.grossAmount,r.supplierCreditAmount))) issues.push('SUPPLIER_CREDIT_NOT_RECONCILED');
  const allocations: any[] = Array.isArray(p?.metadataSnapshot?.returnLineAllocations)?p.metadataSnapshot.returnLineAllocations:[];
  const refs=new Set<string>(), names=new Set<string>(), pans=new Set<string>(), origins=new Set<string>(); let valid=allocations.length>0 && new Set(allocations.map(a=>a?.supplierReturnLineId)).size===allocations.length;
  for(const a of allocations){ const original=originals.get(a?.supplierBillId); const l=original?.lines?.find((l:any)=>l.id===a.supplierBillLineId); const op=original?.financeHandoff?.payload; const originalReview=original?purchaseRegisterRow(original,journals):null;
    if(!original || !originalReview || originalReview.issues.some(i=>!['PURCHASE_ORIGIN_NOT_ESTABLISHED','IMPORT_CUSTOMS_ACCOUNTING_NOT_RECONCILED'].includes(i)) || original.status!=='APPROVED' || original.supplierId!==r.supplierId || original.businessId!==r.businessId || original.outletId!==r.outletId || original.financeHandoff?.status!=='POSTED' || !l || !r.lines?.some((rl:any)=>rl.id===a.supplierReturnLineId && rl.purchaseOrderLineId===l.purchaseOrderLineId && rl.goodsReceiptLineId===a.goodsReceiptLineId) || !text(original.vendorInvoiceNumber) || a.vendorInvoiceNumber!==original.vendorInvoiceNumber || !equal(a.grossAmount,money(a.netAmount)?.add(money(a.inputVatAmount)??new D(-1))) || !money(a.netAmount)?.lte(l.netAmount) || !money(a.inputVatAmount)?.lte(l.taxAmount)) {valid=false;continue;}
    origins.add(originalReview.origin); refs.add(original.vendorInvoiceNumber);const name=text(op?.counterparty?.nameSnapshot),pan=text(op?.counterparty?.panOrVatSnapshot); if(name)names.add(name);else valid=false;if(pan)pans.add(pan);else valid=false;
  }
  if (!equal(add(allocations.map(a=>a.netAmount)),p?.totals?.netAmount) || !equal(add(allocations.map(a=>a.inputVatAmount)),p?.totals?.inputVatAmount) || !equal(add(allocations.map(a=>a.grossAmount)),p?.totals?.grossAmount) || !equal(money(p?.totals?.taxableAmount)?.add(money(p?.totals?.nonTaxableAmount)??new D(-1)),p?.totals?.netAmount)) valid=false;
  if(!valid || names.size!==1 || pans.size!==1) issues.push('ORIGINAL_BILL_ALLOCATION_OR_IDENTITY_NOT_RECONCILED');
  const origin = valid && names.size===1 && pans.size===1 && origins.size===1 ? [...origins][0] : 'UNVERIFIED';
  if(origin==='UNVERIFIED') issues.push('PURCHASE_ORIGIN_NOT_ESTABLISHED');
  if(origin==='DIRECT_IMPORT') issues.push('IMPORT_CUSTOMS_ACCOUNTING_NOT_RECONCILED');
  return {id:r.id,outletId:r.outletId,date:date(hasCredit?r.supplierCreditDate:r.returnDate),physicalReturnDate:date(r.returnDate),dateBasis:hasCredit?'SUPPLIER_CREDIT_DATE':'PHYSICAL_RETURN_DATE',reference:r.supplierCreditNoteNumber,internalReference:r.returnNumber,originalInvoices:[...refs].sort(),supplierId:r.supplierId,supplierName:valid&&names.size===1?[...names][0]:null,supplierPan:valid&&pans.size===1?[...pans][0]:null,origin,inputVatEligibility:'NOT_DETERMINED',resolution:r.resolution,resolutionStatus:r.resolutionStatus,status:r.status,financeStatus:h?.status??'MISSING',journalId:h?.postedJournalId??null,...journalReviewFields(h,journals,issues),net:valid?fixed(p?.totals?.netAmount):null,vat:valid?fixed(p?.totals?.inputVatAmount):null,gross:valid?fixed(p?.totals?.grossAmount):null,recordedCredit:fixed(r.supplierCreditAmount),taxable:valid?fixed(p?.totals?.taxableAmount):null,nonTaxable:valid?fixed(p?.totals?.nonTaxableAmount):null,issues,filingReady:false};
}
export async function readProcurementRegister(tx: Prisma.TransactionClient, businessId:string,outletId:string|null,from:string,to:string) {
  const period=registerPeriod(from,to); const scope={businessId,...(outletId===null?{}:{outletId})};
  const bills=await tx.procurementSupplierBill.findMany({where:{...scope,status:'APPROVED',invoiceDate:period},include:{lines:true,financeHandoff:true},orderBy:[{invoiceDate:'asc'},{id:'asc'}],take:limit+1});
  const returns=await tx.procurementSupplierReturn.findMany({where:{...scope,status:{in:['POSTED','REVERSED']},OR:[{supplierCreditDate:period},{supplierCreditDate:null,returnDate:period}]},include:{lines:true,financeHandoff:true},orderBy:[{returnDate:'asc'},{id:'asc'}],take:limit+1});
  if(bills.length>limit||returns.length>limit) throw new BadRequestException('Register exceeds 1000 documents per type. Narrow the date range; results are never silently truncated.');
  const ids=new Set<string>(); for(const r of returns){const p=r.financeHandoff?.payload as any;const a=p?.metadataSnapshot?.returnLineAllocations;if(Array.isArray(a))for(const l of a)if(typeof l?.supplierBillId==='string')ids.add(l.supplierBillId);}
  if(ids.size>5000)throw new BadRequestException('Too many original bill references; narrow the period.');
  const originals=await tx.procurementSupplierBill.findMany({where:{...scope,id:{in:[...ids]}},include:{lines:true,financeHandoff:true}});
  const journalIds=[...new Set([...bills,...returns,...originals].map(d=>d.financeHandoff?.postedJournalId).filter((x):x is string=>typeof x==='string'&&!!x))];
  const journals=await tx.financeJournal.findMany({where:{businessId,id:{in:journalIds}},select:{id:true,accountingEventId:true,status:true,sourceModule:true,sourceDocumentType:true,sourceDocumentId:true,totalDebit:true,totalCredit:true,postingRuleKey:true,postingRuleVersion:true,accountingEvent:true,lines:{select:{lineNumber:true,description:true,debitAmount:true,creditAmount:true}}}});
  const j=new Map(journals.map(x=>[x.id,x])); const originalMap=new Map(originals.map(o=>[o.id,o]));
  const configuredTaxPeriods=await tx.irdTaxPeriod.findMany({where:{businessId,fiscalYear:{businessId},startsOn:{lte:to},endsOn:{gte:from}},select:{periodKey:true,startsOn:true,endsOn:true,status:true,fiscalYear:{select:{name:true}}},orderBy:{startsOn:'asc'},take:101});
  if(configuredTaxPeriods.length>100) throw new BadRequestException('Too many configured tax periods overlap this report. Narrow the date range.');
  return {format:'INTERNAL_REVIEW_ONLY',filingReady:false,from,to,outletId,scope:outletId===null?'BUSINESS':'OUTLET',configuredTaxPeriods:configuredTaxPeriods.map(p=>({periodKey:p.periodKey,startsOn:p.startsOn,endsOn:p.endsOn,status:p.status,fiscalYearName:p.fiscalYear.name})),dateBasis:'AD_STORED_DOCUMENT_DATE_UTC',purchases:bills.map(b=>purchaseRegisterRow(b,j)),purchaseReturns:returns.map(r=>purchaseReturnRegisterRow(r,originalMap,j))};
}

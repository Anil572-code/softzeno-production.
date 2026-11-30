import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

type Context = { businessId:string; outletId:string; userId:string; userName:string; refundId:string };
export type RefundConfirmationInput = { evidence: { allocationId:string; reference:string }[] };
type Authority = { lockOrder:(id:string)=>Promise<void>; refreshCash:(id:string)=>Promise<void>; expectedCash:(id:string)=>Promise<number>; assertFiscalAuthority:(payment:{id:string;businessId:string;taxInvoiceId:string|null;source:"PosInvoice"})=>Promise<void> };
export function isDurableRefundCashReference(value:unknown):boolean {
  return typeof value === 'string' && value.trim().toUpperCase().startsWith('DURABLE_REFUND:');
}
function fail(code:string):never { throw new BadRequestException({code,message:code}); }
function money(value:unknown):bigint {
  const s=String(value??''); if(!/^\d{1,18}(?:\.\d{1,2})?$/.test(s)) fail('REFUND_CONFIRM_INVALID_MONEY');
  const [w,f='']=s.split('.'); return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));
}
function evidence(input:RefundConfirmationInput){
  if(!Array.isArray(input?.evidence)||!input.evidence.length||input.evidence.length>100) fail('REFUND_CONFIRM_EVIDENCE_REQUIRED');
  const map=new Map<string,string>();
  for(const item of input.evidence){
    const id=item?.allocationId, ref=item?.reference;
    if(typeof id!=='string'||!id||id.length>128||typeof ref!=='string'||ref!==ref.trim()||ref.length<4||ref.length>256||/[\x00-\x1f\x7f]/.test(ref)||map.has(id)) fail('REFUND_CONFIRM_INVALID_EVIDENCE');
    map.set(id,ref);
  }
  return map;
}
/** Inactive candidate: call only from an authorized serializable transaction
 * holding the shared outlet lock and locking the live operational day row.
 * Evidence is a human attestation, not a provider API verification. */
export async function confirmDurableRefund(tx:Prisma.TransactionClient,ctx:Context,input:RefundConfirmationInput,authority:Authority){
  const refs=evidence(input);
  const row=await tx.paymentRefund.findFirst({where:{id:ctx.refundId,businessId:ctx.businessId,outletId:ctx.outletId},include:{allocations:true,paymentReceipt:{include:{parts:true}}}});
  if(!row) throw new NotFoundException('Refund not found');
  const p=row.paymentReceipt;
  if(p.businessId!==ctx.businessId||p.outletId!==ctx.outletId||p.source!=='PosInvoice'||!p.orderId||!p.taxInvoiceId) fail('REFUND_CONFIRM_POS_SCOPE_REQUIRED');
  await authority.lockOrder(p.orderId);
  if(row.allocations.length!==refs.size||row.allocations.some(a=>!refs.has(a.id))) fail('REFUND_CONFIRM_EVIDENCE_INCOMPLETE');
  if(row.state==='CONFIRMED'){
    if(!row.confirmedAt||row.allocations.some(a=>!a.confirmedAt||a.confirmationReference!==refs.get(a.id))) fail('REFUND_CONFIRM_REPLAY_CONFLICT');
    return {refund:row,replayed:true};
  }
  if(row.state!=='REQUESTED'&&row.state!=='NEEDS_RECONCILIATION') fail('REFUND_CONFIRM_STATE_INVALID');
  if(row.confirmedAt||row.currency!=='NPR'||p.refundedAt||(p.refundedAmount!==null&&money(p.refundedAmount)!==0n)||!['Completed','PartiallySettled','Settled'].includes(p.status)) fail('REFUND_CONFIRM_LEGACY_OR_STATE_CONFLICT');
  await authority.assertFiscalAuthority({id:p.id,businessId:p.businessId,taxInvoiceId:p.taxInvoiceId,source:"PosInvoice"});
  const day=await tx.businessDay.findFirst({where:{id:row.businessDayId,businessId:ctx.businessId,outletId:ctx.outletId,status:'OPEN',closedAt:null},select:{id:true}});
  if(!day) fail('REFUND_CONFIRM_DAY_CLOSED');
  let sum=0n;const parts=new Set<string>();const cash=new Map<string,bigint>();
  for(const a of row.allocations){
    const original=p.parts.find(part=>part.id===a.paymentPartId);
    const amount=money(a.amount);
    if(!original||parts.has(original.id)||original.method!==a.method||amount<=0n||amount>money(original.amount)||a.confirmedAt||a.confirmationReference) fail('REFUND_CONFIRM_ALLOCATION_INVALID');
    parts.add(original.id);sum+=amount;
    if(a.method==='Cash'){
      if(!a.cashSessionId) fail('REFUND_CONFIRM_CASH_SESSION_REQUIRED');
      const session=await tx.cashSession.findFirst({where:{id:a.cashSessionId,businessId:ctx.businessId,outletId:ctx.outletId,businessDayId:row.businessDayId,status:'Open',closedAt:null},select:{id:true}});
      if(!session) fail('REFUND_CONFIRM_CASH_SESSION_CLOSED');
      cash.set(session.id,(cash.get(session.id)??0n)+amount);
    } else {
      if(a.cashSessionId||!['QR','Card','DigitalPayment','BankTransfer','Cheque'].includes(a.method)) fail('REFUND_CONFIRM_METHOD_INVALID');
      // Only bank-settled tenders (or direct bank transfers) in this candidate.
      // Pending processor reversals require separate settlement reconciliation.
      if(original.settlementStatus!=='Settled'&&!(a.method==='BankTransfer'&&original.settlementStatus==='NotRequired')) fail('REFUND_CONFIRM_PROCESSOR_RECONCILIATION_REQUIRED');
    }
  }
  if(sum!==money(row.amount)||sum<=0n||sum>money(p.amount)) fail('REFUND_CONFIRM_TOTAL_INVALID');
  for(const [id,amount] of cash){if(money(await authority.expectedCash(id))<amount) fail('REFUND_CONFIRM_CASH_INSUFFICIENT');}
  // All checks precede writes. Caller supplies a single transaction; state CAS,
  // allocation confirmations, cash movements and audit commit together.
  const now=new Date();
  const changed=await tx.paymentRefund.updateMany({where:{id:row.id,businessId:ctx.businessId,outletId:ctx.outletId,state:row.state,confirmedAt:null},data:{state:'CONFIRMED',confirmedAt:now}});
  if(changed.count!==1) fail('REFUND_CONFIRM_CONCURRENT_TRANSITION');
  for(const a of row.allocations){
    const count=await tx.paymentRefundAllocation.updateMany({where:{id:a.id,refundId:row.id,confirmedAt:null},data:{confirmedAt:now,confirmationReference:refs.get(a.id)!}});
    if(count.count!==1) fail('REFUND_CONFIRM_CONCURRENT_ALLOCATION');
    if(a.method==='Cash') await tx.cashMovement.create({data:{businessId:ctx.businessId,outletId:ctx.outletId,businessDayId:row.businessDayId,cashSessionId:a.cashSessionId,direction:'CashOut',sourceReference:`DURABLE_REFUND:${row.id}:${a.id}`,amount:a.amount,note:'Confirmed POS cash refund',userId:ctx.userId,userName:ctx.userName}});
  }
  for(const id of cash.keys()) await authority.refreshCash(id);
  await tx.paymentAuditLog.create({data:{businessId:ctx.businessId,outletId:ctx.outletId,userId:ctx.userId,userName:ctx.userName,action:'PaymentRefunded',entityType:'PaymentRefund',entityId:row.id,reason:row.reason,beforeData:{state:row.state},afterData:{state:'CONFIRMED',confirmationMode:'MANUAL_ATTESTATION',receiptId:p.id,businessDayId:row.businessDayId,amount:String(row.amount),confirmedAt:now.toISOString(),allocations:row.allocations.map(a=>({id:a.id,method:a.method,amount:String(a.amount),cashSessionId:a.cashSessionId,reference:refs.get(a.id)!}))}}});
  const refund=await tx.paymentRefund.findFirstOrThrow({where:{id:row.id,businessId:ctx.businessId,outletId:ctx.outletId},include:{allocations:true}});
  return {refund,replayed:false};
}

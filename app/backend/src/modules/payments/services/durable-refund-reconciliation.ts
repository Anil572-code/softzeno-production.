import { createHash } from 'node:crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export type RefundReconciliationInput = {
  outcome: 'NEEDS_RECONCILIATION' | 'FAILED';
  reason: string;
  // FAILED requires a verified no-money-moved attestation for every allocation.
  evidence: { allocationId: string; reference: string; noMoneyMoved: true }[];
};
type Context = {businessId:string;outletId:string;userId:string;userName:string;refundId:string};
function fail(code:string):never {throw new BadRequestException({code,message:code});}
function validText(v:unknown,min:number,max:number):v is string {return typeof v==='string'&&v===v.trim()&&v.length>=min&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);}
/** Candidate only. Caller must authorize reconciliation and acquire shared outlet
 * and operational locks in a serializable transaction. No processor call or money
 * movement. A FAILED attestation is valid only when no allocation moved money. */
export async function reconcileDurableRefund(tx:Prisma.TransactionClient,ctx:Context,input:RefundReconciliationInput,lockOrder:(id:string)=>Promise<void>){
  if(!input||!['NEEDS_RECONCILIATION','FAILED'].includes(input.outcome)||!validText(input.reason,4,500)||!Array.isArray(input.evidence)||input.evidence.length>100) fail('REFUND_RECON_INPUT_INVALID');
  const evidence=new Map<string,string>();
  for(const e of input.evidence){
    if(!e||!validText(e.allocationId,1,128)||!validText(e.reference,4,256)||e.noMoneyMoved!==true||evidence.has(e.allocationId))fail('REFUND_RECON_EVIDENCE_INVALID');
    evidence.set(e.allocationId,e.reference);
  }
  // An uncertain outcome must not claim verified failure of any allocation.
  if(input.outcome==='NEEDS_RECONCILIATION'&&evidence.size)fail('REFUND_RECON_PARTIAL_OUTCOME_UNSUPPORTED');
  const row=await tx.paymentRefund.findFirst({where:{id:ctx.refundId,businessId:ctx.businessId,outletId:ctx.outletId},include:{allocations:true,paymentReceipt:true,businessDay:{select:{businessId:true,outletId:true}}}});
  if(!row)throw new NotFoundException('Refund not found');
  const p=row.paymentReceipt;
  if(p.businessId!==ctx.businessId||p.outletId!==ctx.outletId||p.source!=='PosInvoice'||!p.orderId||!p.taxInvoiceId||row.businessDay.businessId!==ctx.businessId||row.businessDay.outletId!==ctx.outletId)fail('REFUND_RECON_SCOPE_INVALID');
  await lockOrder(p.orderId);
  if(row.confirmedAt||!row.allocations.length||row.allocations.some(a=>a.confirmedAt||a.confirmationReference))fail('REFUND_RECON_CONFIRMED_OR_PARTIAL');
  if(input.outcome==='FAILED'&&(row.allocations.length!==evidence.size||row.allocations.some(a=>!evidence.has(a.id))))fail('REFUND_RECON_COMPLETE_FAILURE_EVIDENCE_REQUIRED');
  const action=input.outcome==='FAILED'?'RefundFailureConfirmed':'RefundReconciliationRequired';
  const entries=Array.from(evidence.entries()).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([allocationId,reference])=>({allocationId,reference,noMoneyMoved:true}));
  const fingerprint=createHash('sha256').update(JSON.stringify({outcome:input.outcome,reason:input.reason,evidence:entries})).digest('hex');
  if(row.state===input.outcome){
    const prior=await tx.paymentAuditLog.findFirst({where:{businessId:ctx.businessId,outletId:ctx.outletId,entityType:'PaymentRefund',entityId:row.id,action},orderBy:[{createdAt:'desc'},{id:'desc'}]});
    const data=prior?.afterData;
    if(!data||typeof data!=='object'||Array.isArray(data)||data.fingerprint!==fingerprint)fail('REFUND_RECON_REPLAY_CONFLICT');
    return {refund:row,replayed:true};
  }
  if(row.state!=='REQUESTED'&&!(row.state==='NEEDS_RECONCILIATION'&&input.outcome==='FAILED'))fail('REFUND_RECON_STATE_INVALID');
  const change=await tx.paymentRefund.updateMany({where:{id:row.id,businessId:ctx.businessId,outletId:ctx.outletId,state:row.state,confirmedAt:null},data:{state:input.outcome}});
  if(change.count!==1)fail('REFUND_RECON_CONCURRENT_TRANSITION');
  await tx.paymentAuditLog.create({data:{businessId:ctx.businessId,outletId:ctx.outletId,userId:ctx.userId,userName:ctx.userName,action,entityType:'PaymentRefund',entityId:row.id,reason:input.reason,beforeData:{state:row.state},afterData:{state:input.outcome,receiptId:p.id,businessDayId:row.businessDayId,amount:String(row.amount),evidence:entries,fingerprint,mode:'MANUAL_ATTESTATION',moneyMovement:'NONE_RECORDED_BY_THIS_TRANSITION'}}});
  const refund=await tx.paymentRefund.findFirstOrThrow({where:{id:row.id,businessId:ctx.businessId,outletId:ctx.outletId},include:{allocations:true}});
  return {refund,replayed:false};
}

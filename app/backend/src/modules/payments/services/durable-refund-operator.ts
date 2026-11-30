import { BadRequestException } from '@nestjs/common';
import type { RefundReservationInput } from './durable-refund-reservation';
import type { RefundConfirmationInput } from './durable-refund-confirmation';
import type { RefundReconciliationInput } from './durable-refund-reconciliation';
function fail(): never { throw new BadRequestException({code:'REFUND_OPERATOR_INPUT_INVALID',message:'Invalid refund request or scope.'}); }
function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!keys.includes(k))) fail();
  return value as Record<string,unknown>;
}
function text(value:unknown,min:number,max:number):string {
  if(typeof value!=='string'||value!==value.trim()||value.length<min||value.length>max||/[\x00-\x1f\x7f]/.test(value)) fail();
  return value;
}
export function assertRefundOperatorScope(outletId: string, headers: Record<string, unknown>, query: unknown) {
  text(outletId,1,128); record(query,[]);
  const primary=headers['x-softzeno-outlet-id']; const fallback=headers['x-outlet-id'];
  if ((primary??fallback)!==outletId || (primary!==undefined&&primary!==outletId) || (fallback!==undefined&&fallback!==outletId)) fail();
}
export function operatorReserve(value:unknown):RefundReservationInput {
  const b=record(value,['requestKey','reason','allocations']);
  if(!Array.isArray(b.allocations)||b.allocations.length!==1) fail();
  const a=record(b.allocations[0],['paymentPartId','amount','cashSessionId']);
  const amount=text(a.amount,1,21);
  if(!/^\d{1,18}(?:\.\d{1,2})?$/.test(amount)||!/[1-9]/.test(amount)) fail();
  return {requestKey:text(b.requestKey,1,128),reason:text(b.reason,4,500),allocations:[{paymentPartId:text(a.paymentPartId,1,128),amount,...(a.cashSessionId===undefined?{}:{cashSessionId:text(a.cashSessionId,1,128)})}]};
}
export function operatorConfirm(value:unknown):RefundConfirmationInput {
  const b=record(value,['evidence']); if(!Array.isArray(b.evidence)||b.evidence.length!==1) fail();
  const e=record(b.evidence[0],['allocationId','reference']);
  return {evidence:[{allocationId:text(e.allocationId,1,128),reference:text(e.reference,4,256)}]};
}
export function operatorReconcile(value:unknown):RefundReconciliationInput {
  const b=record(value,['outcome','reason','evidence']);
  const outcome=b.outcome; if(outcome!=='FAILED'&&outcome!=='NEEDS_RECONCILIATION') fail();
  if(!Array.isArray(b.evidence)||b.evidence.length!==(outcome==='FAILED'?1:0)) fail();
  return {outcome,reason:text(b.reason,4,500),evidence:b.evidence.map(item=>{const e=record(item,['allocationId','reference','noMoneyMoved']);if(e.noMoneyMoved!==true) fail(); return {allocationId:text(e.allocationId,1,128),reference:text(e.reference,4,256),noMoneyMoved:true as const};})};
}

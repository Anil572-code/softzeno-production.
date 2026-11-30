import type { Prisma } from '@prisma/client';

type Scope = {businessDayIds: readonly string[];outletId?: string} | {from:Date;to:Date;outletId?:string};
const methods=['Cash','QR','Card','DigitalPayment','BankTransfer','Cheque'] as const;
function money(value:unknown):bigint {
  const s=String(value??'');if(!/^\d{1,18}(?:\.\d{1,2})?$/.test(s))throw new Error('DURABLE_REFUND_REPORT_INVALID_MONEY');
  const [w,f='']=s.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));
}
function decimal(n:bigint):string {return `${n/100n}.${(n%100n).toString().padStart(2,'0')}`;}
/** Separate confirmed durable-refund metric. Never subtract from historic receipt
 * totals or add to cash movements here. Legacy refunds remain separately reported.
 * Caller must already authorize the business and every requested outlet/day. */
export async function readDurableRefundSummary(db:Pick<Prisma.TransactionClient,'paymentRefund'>,businessId:string,scope:Scope){
  const byMethod = Object.fromEntries(methods.map(m=>[m,0n]));
  let total=0n,count=0;
  if(!businessId||('businessDayIds' in scope?scope.businessDayIds.some(id=>!id):!(scope.from instanceof Date)||!(scope.to instanceof Date)||!Number.isFinite(+scope.from)||!Number.isFinite(+scope.to)||scope.from>scope.to))throw new Error('DURABLE_REFUND_REPORT_SCOPE_INVALID');
  const filter:Prisma.PaymentRefundWhereInput='businessDayIds' in scope?{businessDayId:{in:[...scope.businessDayIds]}}:{confirmedAt:{gte:scope.from,lte:scope.to}};
  const rows= 'businessDayIds' in scope&&!scope.businessDayIds.length?[]:await db.paymentRefund.findMany({where:{businessId,state:'CONFIRMED',confirmedAt:{not:null},...('businessDayIds' in scope?filter:{confirmedAt:{not:null,gte:scope.from,lte:scope.to}}),...(scope.outletId?{outletId:scope.outletId}:{})},select:{id:true,businessId:true,outletId:true,businessDayId:true,currency:true,amount:true,confirmedAt:true,paymentReceipt:{select:{businessId:true,outletId:true,refundedAt:true,refundedAmount:true}},businessDay:{select:{businessId:true,outletId:true}},allocations:{select:{method:true,amount:true,confirmedAt:true,confirmationReference:true}}}});
  const seen=new Set<string>();
  for(const r of rows){
    if(seen.has(r.id)||r.businessId!==businessId||r.paymentReceipt.businessId!==businessId||r.businessDay.businessId!==businessId||r.outletId!==r.paymentReceipt.outletId||r.outletId!==r.businessDay.outletId||(scope.outletId&&r.outletId!==scope.outletId)||r.currency!=='NPR'||!r.confirmedAt||r.paymentReceipt.refundedAt||(r.paymentReceipt.refundedAmount!==null&&money(r.paymentReceipt.refundedAmount)!==0n))throw new Error('DURABLE_REFUND_REPORT_SCOPE_OR_LEGACY_CONFLICT');
    if('businessDayIds' in scope?!scope.businessDayIds.includes(r.businessDayId):r.confirmedAt<scope.from||r.confirmedAt>scope.to)throw new Error('DURABLE_REFUND_REPORT_PERIOD_CONFLICT');
    seen.add(r.id);let sum=0n;
    for(const a of r.allocations){const n=money(a.amount);if(!methods.some(m=>m===a.method)||n<=0n||!a.confirmedAt||+a.confirmedAt!==+r.confirmedAt||!a.confirmationReference)throw new Error('DURABLE_REFUND_REPORT_ALLOCATION_INVALID');sum+=n;byMethod[a.method]+=n;}
    if(sum<=0n||sum!==money(r.amount))throw new Error('DURABLE_REFUND_REPORT_TOTAL_INVALID');total+=sum;count++;
  }
  return {basis:'CONFIRMED_DURABLE_ONLY' as const,currency:'NPR',count,total:decimal(total),byMethod:Object.fromEntries(methods.map(m=>[m,decimal(byMethod[m])]))};
}

/** Combined movement metric, deliberately NOT a replacement for receipt net totals.
 * Durable records have explicit refund-day IDs; legacy records only have recorded
 * refund timestamps. Legacy tender allocations are not reconstructed. */
export async function readCombinedRefundActivity(db: Pick<import('@prisma/client').PrismaClient,'$transaction'>, businessId:string, scope:Scope) {
  return db.$transaction(async tx => {
    const durable = await readDurableRefundSummary(tx,businessId,scope);
    let windows:{from:Date;to:Date}[]=[];
    if ('businessDayIds' in scope) {
      const ids=[...new Set(scope.businessDayIds)];
      if(ids.length!==scope.businessDayIds.length|| (ids.length>0&&!scope.outletId)) throw new Error('REFUND_ACTIVITY_DAY_SCOPE_INVALID');
      if(ids.length){
        const days=await tx.businessDay.findMany({where:{id:{in:ids},businessId,outletId:scope.outletId},select:{id:true,businessId:true,outletId:true,openedAt:true,closedAt:true,status:true}});
        if(days.length!==ids.length||new Set(days.map(d=>d.id)).size!==ids.length||days.some(d=>!ids.includes(d.id)||d.businessId!==businessId||d.outletId!==scope.outletId))throw new Error('REFUND_ACTIVITY_DAY_SCOPE_INVALID');
        const now=new Date();
        windows=days.map(d=>{
          if(!['OPEN','CLOSING','CLOSED'].includes(d.status)|| (d.status==='CLOSED'&&!d.closedAt))throw new Error('REFUND_ACTIVITY_DAY_SCOPE_INVALID');
          return {from:d.openedAt,to:d.closedAt??now};
        });
      }
    }else{windows=[{from:scope.from,to:scope.to}];}
    windows.sort((a,b)=>+a.from-+b.from);
    if(windows.some((w,i)=>!Number.isFinite(+w.from)||!Number.isFinite(+w.to)||w.from>w.to||(i>0&&w.from<=windows[i-1].to)))throw new Error('REFUND_ACTIVITY_WINDOW_INVALID');
    const rows=windows.length?await tx.paymentReceipt.findMany({where:{businessId,...(scope.outletId?{outletId:scope.outletId}:{}),OR:windows.map(w=>({refundedAt:{gte:w.from,lte:w.to}}))},select:{id:true,businessId:true,outletId:true,status:true,amount:true,refundedAmount:true,refundedAt:true,refundTransactions:{where:{state:{in:['REQUESTED','NEEDS_RECONCILIATION','CONFIRMED']}},take:1,select:{id:true}}}}):[];
    const seen=new Set<string>();let legacyTotal=0n;
    for(const r of rows){
      if(seen.has(r.id)||r.businessId!==businessId||(scope.outletId&&r.outletId!==scope.outletId)||r.status!=='Refunded'||!r.refundedAt||!windows.some(w=>r.refundedAt!>=w.from&&r.refundedAt!<=w.to)||r.refundTransactions.length||r.refundedAmount===null)throw new Error('REFUND_ACTIVITY_LEGACY_CONFLICT');
      const n=money(r.refundedAmount);if(n<=0n||n>money(r.amount))throw new Error('REFUND_ACTIVITY_LEGACY_AMOUNT_INVALID');
      seen.add(r.id);legacyTotal+=n;
    }
    return {basis:'RECORDED_REFUND_ACTIVITY' as const,currency:'NPR',legacyBasis:'RECORDED_REFUNDED_AT' as const,durableBasis:'CONFIRMED_REFUND' as const,legacyRecorded:{count:seen.size,total:decimal(legacyTotal),allocationKnown:false as const},durableConfirmed:durable,total:decimal(legacyTotal+money(durable.total)),count:seen.size+durable.count,legacyBusinessDayAttribution:'TIMESTAMP_WINDOW_NOT_EXPLICIT_LINK' as const,providerVerified:false as const};
  },{isolationLevel:'RepeatableRead'});
}

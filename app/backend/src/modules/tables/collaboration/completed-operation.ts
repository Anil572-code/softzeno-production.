/** Completed-action protocol, deliberately not exposed by any controller yet. */
import { DraftError, validId, validateItems, validatePatch } from './draft-protocol';
import type { Draft, DraftStore, RecordJson, Scope } from './draft-protocol';
export type CompletedChange = { itemId: string; before: RecordJson; after: RecordJson };
export type CompletedOperation = { operationId: string; baseRevision: number; changes: CompletedChange[] };
export type CompletedReceipt = { operationId: string; revision: number; duplicate: boolean };
const fail = (code: string): never => { throw new DraftError(code); };
const record = (v: unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const exact = (v: Record<string,unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(v,k));
const scalar = (v:unknown) => v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
const own = (v:Record<string,unknown>, k:string) => Object.prototype.hasOwnProperty.call(v,k);
export function parseCompletedOperation(input: unknown): CompletedOperation {
  if (!record(input) || !exact(input,['operationId','baseRevision','changes']) || !validId(input.operationId) || typeof input.baseRevision !== 'number' || !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0 || input.baseRevision > 2147483647 || !Array.isArray(input.changes) || input.changes.length < 1 || input.changes.length > 50) return fail('INVALID_OPERATION');
  const ids = new Set<string>();
  const changes:CompletedChange[] = [];
  for (const c of input.changes as unknown[]) {
    if (!record(c) || !exact(c,['itemId','before','after']) || !validId(c.itemId) || ids.has(c.itemId) || !record(c.before) || !record(c.after)) return fail('INVALID_OPERATION');
    const before=c.before, after=c.after;
    const keys = Object.keys(after).sort();
    if (!keys.length || keys.length > 8 || !exact(before,keys) || keys.some(k=>['__proto__','constructor','prototype'].includes(k) || !scalar(before[k]) || !scalar(after[k]) || before[k]===after[k])) return fail('INVALID_OPERATION');
    ids.add(c.itemId);
    // Canonical order for idempotency independent of JSON property order.
    changes.push({itemId:c.itemId,before:Object.fromEntries(keys.map(k=>[k,before[k]])) as RecordJson,after:Object.fromEntries(keys.map(k=>[k,after[k]])) as RecordJson});
  }
  const op={operationId:input.operationId,baseRevision:input.baseRevision,changes};
  if (new TextEncoder().encode(JSON.stringify(op)).length>65536) return fail('INVALID_OPERATION');
  return op;
}
/** One atomic completed action. No lease or stale whole-document overwrite. Scope must be authorized by the caller. */
export async function commitCompletedOperation(store:DraftStore,scope:Scope,draftId:string,input:unknown):Promise<CompletedReceipt> {
  if (![scope.businessId,scope.outletId,scope.areaId,scope.actorId,draftId].every(validId)) return fail('INVALID_SCOPE');
  const op=parseCompletedOperation(input), requestKey='completed-v1:'+JSON.stringify(op);
  return store.transaction(async tx=>{
    const draft=await tx.lockDraft(scope,draftId);
    if (!draft || draft.id!==draftId || draft.businessId!==scope.businessId || draft.outletId!==scope.outletId || draft.areaId!==scope.areaId) return fail('DRAFT_NOT_FOUND');
    const prior=await tx.findReceipt(draftId,scope.actorId,op.operationId);
    if (prior) {
      if (prior.requestKey!==requestKey) return fail('OPERATION_ID_REUSED');
      return {operationId:op.operationId,revision:prior.revision,duplicate:true};
    }
    if (op.baseRevision>draft.revision || draft.revision>=2147483647) return fail('REVISION_CONFLICT');
    validateItems(draft.items,scope.areaId);
    const byId=new Map(draft.items.map(i=>[i.id,i]));
    const changed=new Map<string,RecordJson>();
    for (const c of op.changes) {
      const item=byId.get(c.itemId);
      if (!item) return fail('ITEM_NOT_FOUND');
      if (item.locked===true) return fail('ITEM_LOCKED');
      validatePatch(item.type,c.after);
      // A stale floor revision is safe only when every touched property still matches its observed value.
      for (const k of Object.keys(c.after)) if (!own(item,k) || item[k]!==c.before[k]) return fail('PROPERTY_CONFLICT');
      changed.set(c.itemId,{...item,...c.after});
    }
    const next:Draft={...draft,revision:draft.revision+1,items:draft.items.map(i=>changed.get(String(i.id))??i)};
    validateItems(next.items,scope.areaId);
    if (!await tx.writeDraft(next,draft.revision)) return fail('REVISION_CONFLICT');
    await tx.insertReceipt(draftId,{actorId:scope.actorId,operationId:op.operationId,requestKey,revision:next.revision});
    return {operationId:op.operationId,revision:next.revision,duplicate:false};
  });
}

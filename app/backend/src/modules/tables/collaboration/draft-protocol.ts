/** E5-P1B candidate, protocol v1. No runtime routes or operational writes. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type RecordJson = { [key: string]: Json };
export type Scope = { businessId: string; outletId: string; areaId: string; actorId: string };
export type Draft = { id: string; businessId: string; outletId: string; areaId: string; sourceLayoutId: string; sourceVersion: number; revision: number; items: RecordJson[] };
export type Receipt = { actorId: string; operationId: string; requestKey: string; revision: number };
export type Result = { revision: number; duplicate: boolean };
export class DraftError extends Error { constructor(public readonly code: string) { super(code); } }
const fail = (code: string): never => { throw new DraftError(code); };
const isRecord = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
export const validId = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(x) && !['__proto__','constructor','prototype'].includes(x);
const reserved = new Set(['__proto__','constructor','prototype']);
const countBytes = (s: string) => new TextEncoder().encode(s).length;
function assertJson(value: unknown, depth = 0): asserts value is Json {
  if (depth > 24) fail('INVALID_JSON');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) { for (const v of value) assertJson(v, depth + 1); return; }
  if (isRecord(value)) { for (const [k,v] of Object.entries(value)) { if (reserved.has(k)) fail('INVALID_JSON'); assertJson(v,depth+1); } return; }
  fail('INVALID_JSON');
}
function stable(value: Json): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k)+':'+stable(value[k])).join(',') + '}';
}
function exactKeys(x: Record<string,unknown>, expected: string[]) {
  if (Object.keys(x).length !== expected.length || expected.some(k => !Object.prototype.hasOwnProperty.call(x,k))) fail('INVALID_OPERATION');
}
function assertScope(scope: Scope, draft: Draft) {
  if (![scope.businessId, scope.outletId, scope.areaId, scope.actorId].every(validId)) fail('INVALID_SCOPE');
  if (scope.businessId !== draft.businessId || scope.outletId !== draft.outletId || scope.areaId !== draft.areaId) fail('DRAFT_NOT_FOUND');
}
const itemTypes = new Set(['block','zone','text','seating','line']);
const palette = new Set(['emerald','green','sky','blue','violet','amber','orange','red','slate','zinc']);
export function validateItems(items: unknown, areaId: string): asserts items is RecordJson[] {
  if (!Array.isArray(items) || items.length > 2000) return fail('INVALID_ITEMS');
  const ids = new Set<string>();
  for (const item of items) {
    if (!isRecord(item) || !validId(item.id) || item.areaId !== areaId || typeof item.type !== 'string' || !itemTypes.has(item.type) || ids.has(item.id)) return fail('INVALID_ITEMS');
    ids.add(item.id); assertJson(item);
  }
  if (countBytes(JSON.stringify(items)) > 2_000_000) fail('DRAFT_TOO_LARGE');
}
export function validatePatch(type: Json, patch: Record<string,unknown>) {
  const keys = Object.keys(patch);
  if (!keys.length || keys.length > 8) fail('INVALID_PATCH');
  for (const k of keys) {
    const v = patch[k];
    const position = type === 'line' ? ['x1','y1','x2','y2'].includes(k) : ['x','y','width','height','rotation'].includes(k);
    if (position && typeof v === 'number' && Number.isFinite(v)) {
      const min = ['width','height'].includes(k) ? (type === 'seating' ? 0.25 : 2) : k === 'rotation' ? -360 : type === 'line' ? 0 : -5000;
      const max = k === 'rotation' ? 360 : type === 'line' ? 100 : 5000;
      if (v >= min && v <= max) continue;
    }
    if (k === 'opacity' && typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) continue;
    if (k === 'text' && type === 'text' && typeof v === 'string' && v.length <= 120 && countBytes(v) <= 480) continue;
    if (k === 'color' && ['text','zone','block','line'].includes(String(type)) && typeof v === 'string' && palette.has(v)) continue;
    fail('INVALID_PATCH');
  }
}
export interface DraftTransaction {
  /** Must acquire a row lock scoped by business, outlet, floor and draft ID; also verify active floor. */
  lockDraft(scope: Scope, draftId: string): Promise<Draft | null>;
  findReceipt(draftId: string, actorId: string, operationId: string): Promise<Receipt | null>;
  /** Compare-and-set inside the same transaction; return false if revision changed. */
  writeDraft(draft: Draft, expectedRevision: number): Promise<boolean>;
  insertReceipt(draftId: string, receipt: Receipt): Promise<void>;
}
export interface DraftStore { transaction<T>(fn: (tx: DraftTransaction) => Promise<T>): Promise<T>; }
/** Scope must be populated from authenticated, authorized server context, never a body. */
export async function commitOperation(store: DraftStore, scope: Scope, draftId: string, input: unknown): Promise<Result> {
  if (!validId(draftId) || !isRecord(input)) return fail('INVALID_OPERATION');
  exactKeys(input,['operationId','expectedRevision','itemId','patch']);
  assertJson(input);
  if (countBytes(JSON.stringify(input)) > 16384 || !validId(input.operationId) || !validId(input.itemId) || typeof input.expectedRevision !== 'number' || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || !isRecord(input.patch)) return fail('INVALID_OPERATION');
  const operationId = input.operationId, expectedRevision = input.expectedRevision, itemId = input.itemId, patch = input.patch as RecordJson;
  const requestKey = stable(input);
  return store.transaction(async tx => {
    const draft = await tx.lockDraft(scope,draftId);
    if (!draft) return fail('DRAFT_NOT_FOUND');
    assertScope(scope,draft);
    if (draft.id !== draftId) return fail('DRAFT_NOT_FOUND');
    const prior = await tx.findReceipt(draftId,scope.actorId,operationId);
    if (prior) {
      if (prior.requestKey !== requestKey) return fail('OPERATION_ID_REUSED');
      return {revision:prior.revision,duplicate:true};
    }
    if (draft.revision !== expectedRevision || draft.revision >= 2147483647) return fail('REVISION_CONFLICT');
    validateItems(draft.items,scope.areaId);
    const item = draft.items.find(x => x.id === itemId);
    if (!item) return fail('ITEM_NOT_FOUND');
    if (item.locked === true) return fail('ITEM_LOCKED');
    validatePatch(item.type,patch);
    const next: Draft = {...draft,revision:draft.revision+1,items:draft.items.map(x => x.id === itemId ? {...x,...patch} : x)};
    validateItems(next.items,scope.areaId);
    if (!await tx.writeDraft(next,draft.revision)) return fail('REVISION_CONFLICT');
    await tx.insertReceipt(draftId,{actorId:scope.actorId,operationId,requestKey,revision:next.revision});
    return {revision:next.revision,duplicate:false};
  });
}

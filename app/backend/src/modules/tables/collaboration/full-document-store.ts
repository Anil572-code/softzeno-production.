import { DraftError, Scope, validId } from './draft-protocol';
import { lockFloor, verifyScope } from './draft-initialization';
import { applyFullDocumentChanges, FullDocument, validateFullDocument, seedFullDocument } from './full-document';
import { readPublicationSource } from './full-document-source';
import { PublicationPreview, buildPublicationWritePlan, requiresCatalogueEditingSupport } from './publication-plan';
import type { SqlClient, SqlTransaction } from './postgres-store';

// Native draft envelope preserves the installed JSON-array CHECK constraint.
// Legacy pilot item arrays cannot be decoded as native documents.
type Row = {id:string;businessId:string;outletId:string;areaId:string;sourceLayoutId:string;sourceVersion:number;revision:number;items:unknown;leaseActive:boolean};
export type FullDraft = {draftId:string;revision:number;document:FullDocument};
export type FullReceipt = {operationId:string;revision:number;duplicate:boolean};
const fail=(code:string):never=>{throw new DraftError(code);};
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=2147483647;
const plain=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
function canonical(v:unknown,depth=0):string {
 if(depth>24) return fail('INVALID_OPERATION');
 if(v===null||typeof v==='boolean'||typeof v==='string'||typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(x=>canonical(x,depth+1)).join(',')+']';
 if(!plain(v))return fail('INVALID_OPERATION');
 return '{'+Object.keys(v).sort().map(k=>{if(['__proto__','constructor','prototype'].includes(k))return fail('INVALID_OPERATION');return JSON.stringify(k)+':'+canonical(v[k],depth+1);}).join(',')+'}';
}
async function lockedRow(sql:SqlTransaction,scope:Scope):Promise<Row|undefined>{
 if(!await lockFloor(sql,scope))return fail('DRAFT_NOT_FOUND');
 const rows=await sql.$queryRaw<Row[]>`SELECT "id","businessId","outletId","areaId","sourceLayoutId","sourceVersion","revision","items",COALESCE("leaseExpiresAt">clock_timestamp(),false) AS "leaseActive" FROM "TablesCollaborationDraft" WHERE "areaId"=${scope.areaId} FOR UPDATE`;
 if(rows.length>1)return fail('DRAFT_SCOPE_CONFLICT');
 const row=rows[0];if(row&&(row.businessId!==scope.businessId||row.outletId!==scope.outletId||row.areaId!==scope.areaId))return fail('DRAFT_SCOPE_CONFLICT');
 if(row?.leaseActive)return fail('LEGACY_LEASE_ACTIVE');return row;
}
async function verifySource(sql:SqlTransaction,s:Scope,row:Row){
 const sources=await sql.$queryRaw<{id:string;version:number}[]>`SELECT "id","version" FROM "FloorLayout" WHERE "businessId"=${s.businessId} AND "areaId"=${s.areaId} AND "isActive"=true LIMIT 2`;
 if(sources.length!==1||sources[0].id!==row.sourceLayoutId||sources[0].version!==row.sourceVersion)return fail('SOURCE_CHANGED');
}
/** Protect the current design-only contract from cross-lane changes to table identity or effective seats. */
async function verifyOperationalMembership(sql:SqlTransaction,scope:Scope,document:FullDocument){
 const rows=await sql.$queryRaw<{id:string;businessId:string;outletId:string;areaId:string;seats:number|null;capacity:number|null}[]>`SELECT "id","businessId","outletId","areaId","seats","capacity" FROM "RestaurantTable" WHERE "areaId"=${scope.areaId} LIMIT 2001`;
 const expected=new Map(document.tables.map(t=>[t.id,t.seats]));
 if(rows.length!==expected.size)return fail('SOURCE_CHANGED');
 for(const t of rows){if(t.businessId!==scope.businessId||t.outletId!==scope.outletId||t.areaId!==scope.areaId||!expected.has(t.id)||expected.get(t.id)!==(t.seats??t.capacity))return fail('SOURCE_CHANGED');expected.delete(t.id);}
 if(expected.size)return fail('SOURCE_CHANGED');
}
function decode(row:Row):FullDraft {
 if(!Array.isArray(row.items)||row.items.length!==1||!plain(row.items[0])||row.items[0].kind!=='softzeno-native-document-v2')return fail('LEGACY_DRAFT_RECONCILIATION_REQUIRED');
 const envelope=row.items[0];
 if(!validId(row.id)||!revision(row.revision)||Object.keys(envelope).length!==2||!plain(envelope.document))return fail('INVALID_DOCUMENT');
 const document=envelope.document as FullDocument;validateFullDocument(document);
 if(document.areaId!==row.areaId||document.sourceLayoutId!==row.sourceLayoutId||document.sourceVersion!==row.sourceVersion)return fail('DRAFT_SCOPE_CONFLICT');
 return {draftId:row.id,revision:row.revision,document};
}
export type EditorActivation = {mode:'manual'|'draft'|'eligible'|'blocked';reason:string};
const activation=(mode:EditorActivation['mode'],reason:string):EditorActivation=>({mode,reason});
function isNativeEnvelope(items:unknown):boolean{return Array.isArray(items)&&items.length===1&&plain(items[0])&&items[0].kind==='softzeno-native-document-v2';}
// Scope is validated before any inspection. No name or environment-variable convention selects a draft.
async function activationRow(sql:SqlTransaction,scope:Scope):Promise<Row|undefined>{
 if(!await lockFloor(sql,scope))return fail('DRAFT_NOT_FOUND');
 const rows=await sql.$queryRaw<Row[]>`SELECT "id","businessId","outletId","areaId","sourceLayoutId","sourceVersion","revision","items",COALESCE("leaseExpiresAt">clock_timestamp(),false) AS "leaseActive" FROM "TablesCollaborationDraft" WHERE "areaId"=${scope.areaId} FOR UPDATE`;
 if(rows.length>1||rows.some(r=>r.businessId!==scope.businessId||r.outletId!==scope.outletId||r.areaId!==scope.areaId))return fail('DRAFT_SCOPE_CONFLICT');
 return rows[0];
}
async function noOperationalHistory(sql:SqlTransaction,scope:Scope){
 const deps=await sql.$queryRaw<{blocked:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Order" o JOIN "RestaurantTable" t ON t."id"=o."tableId" WHERE t."areaId"=${scope.areaId}) OR EXISTS(SELECT 1 FROM "TableReservation" r JOIN "RestaurantTable" t ON t."id"=r."tableId" WHERE t."areaId"=${scope.areaId}) AS "blocked"`;
 if(deps.length!==1||deps[0].blocked!==false)return fail('PUBLICATION_OPERATIONAL_DEPENDENCY');
}
async function eligibleActivationSource(sql:SqlTransaction,scope:Scope,lockTables:boolean):Promise<FullDocument>{
 // Cheap refusal for used floors before reading the full layout or locking table rows.
 await noOperationalHistory(sql,scope);
 const source=await readPublicationSource({$transaction:fn=>fn(sql)},scope);
 if(source.legacyDraftCount!==0||source.legacyHasEdits||source.legacyLeaseActive)return fail('DRAFT_SCOPE_CONFLICT');
 const document=seedFullDocument(scope,source);
 if(!document.sourceLayoutId||!document.tables.length)return fail('PUBLISHED_SOURCE_REQUIRED');
 // The actual activation serializes against operational row writers; the eligibility read is advisory.
 type TableRow={id:string;businessId:string;outletId:string;areaId:string;seats:number;capacity:number;status:string};
 const tables=lockTables?await sql.$queryRaw<TableRow[]>`SELECT "id","businessId","outletId","areaId","seats","capacity","status" FROM "RestaurantTable" WHERE "areaId"=${scope.areaId} ORDER BY "id" LIMIT 2001 FOR UPDATE`:await sql.$queryRaw<TableRow[]>`SELECT "id","businessId","outletId","areaId","seats","capacity","status" FROM "RestaurantTable" WHERE "areaId"=${scope.areaId} LIMIT 2001`;
 const expected=new Map(document.tables.map(t=>[t.id,t.seats]));
 if(tables.length!==expected.size)return fail('SOURCE_CHANGED');
 for(const t of tables){if(t.businessId!==scope.businessId||t.outletId!==scope.outletId||t.areaId!==scope.areaId||!expected.has(t.id)||t.seats!==expected.get(t.id)||t.capacity!==expected.get(t.id))return fail('SOURCE_CHANGED');if(typeof t.status!=='string'||t.status.trim().toUpperCase()!=='FREE')return fail('PUBLICATION_OPERATIONAL_DEPENDENCY');expected.delete(t.id);}
 if(expected.size)return fail('SOURCE_CHANGED');
 if(lockTables)await noOperationalHistory(sql,scope);
 // Refuse to create a draft that cannot be losslessly published even before the first edit.
 if(requiresCatalogueEditingSupport(source))return fail('PUBLICATION_PROJECTION_BLOCKED');
 buildPublicationWritePlan(scope,document,source);
 return document;
}
/** Shared advisory and write preflight. Caller holds floor/draft lock in a serializable transaction.
 * Preview takes the same locks and checks but performs no writes; publication repeats them.
 */
async function preparePublication(sql:SqlTransaction,scope:Scope,row:Row){
   if(row.revision>=2147483647||row.sourceVersion>=2147483647)return fail('REVISION_CONFLICT');
   const current=decode(row);await verifySource(sql,scope,row);
   // Lock rows before testing dependency existence. The FK checks for new order/reservation inserts must serialize with these locks.
   const tables=await sql.$queryRaw<{id:string;businessId:string;outletId:string;areaId:string;seats:number;capacity:number;status:string;name:string}[]>`SELECT "id","businessId","outletId","areaId","seats","capacity","status","name" FROM "RestaurantTable" WHERE "areaId"=${scope.areaId} ORDER BY "id" LIMIT 2001 FOR UPDATE`;
   const expected=new Map(current.document.tables.map(t=>[t.id,t.seats]));
   if(tables.length!==expected.size||tables.some(t=>t.businessId!==scope.businessId||t.outletId!==scope.outletId||t.areaId!==scope.areaId||!expected.has(t.id)||t.seats!==expected.get(t.id)||t.capacity!==expected.get(t.id)))return fail('SOURCE_CHANGED');
   if(new Set(tables.map(t=>t.id)).size!==tables.length)return fail('SOURCE_CHANGED');
   if(tables.some(t=>typeof t.status!=='string'||t.status.trim().toUpperCase()!=='FREE'))return fail('PUBLICATION_OPERATIONAL_DEPENDENCY');
   const deps=await sql.$queryRaw<{blocked:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Order" o JOIN "RestaurantTable" t ON t."id"=o."tableId" WHERE t."areaId"=${scope.areaId}) OR EXISTS(SELECT 1 FROM "TableReservation" r JOIN "RestaurantTable" t ON t."id"=r."tableId" WHERE t."areaId"=${scope.areaId}) AS "blocked"`;
   if(deps.length!==1||deps[0].blocked!==false)return fail('PUBLICATION_OPERATIONAL_DEPENDENCY');
   const source=await readPublicationSource({$transaction:fn=>fn(sql)},scope);
   if(source.legacyLeaseActive||source.legacyDraftCount!==1)return fail('DRAFT_SCOPE_CONFLICT');
   const lockedNames=new Map(tables.map(t=>[t.id,t.name]));
   if(source.tables.some(t=>!plain(t)||typeof t.name!=='string'||lockedNames.get(String(t.id))!==t.name))return fail('SOURCE_CHANGED');
   const plan=buildPublicationWritePlan(scope,current.document,source);
   const receipts=await sql.$queryRaw<{count:number;first:number;last:number}[]>`SELECT count(*)::int AS "count",COALESCE(min("revision"),0)::int AS "first",COALESCE(max("revision"),0)::int AS "last" FROM "TablesCollaborationOperation" WHERE "draftId"=${row.id}`;
   if(receipts.length!==1||receipts[0].count!==row.revision||receipts[0].first!==(row.revision?1:0)||receipts[0].last!==row.revision||row.revision>10000)return fail('PUBLICATION_RECEIPT_CONFLICT');
   return plan;
}
/** Must be invoked only after authenticating and authorizing the requested floor. */
export class FullDocumentStore {
 constructor(private readonly prisma:SqlClient){}
 /** Read-only, server-owned editor selection. Never seed a draft while opening a floor. */
 activation(scope:Scope,localAllowed:boolean):Promise<EditorActivation>{
  verifyScope(scope);return this.prisma.$transaction(async sql=>{
   const row=await activationRow(sql,scope);
   if(row){if(isNativeEnvelope(row.items))return localAllowed?activation('draft','EXISTING_DRAFT'):activation('blocked','DEPLOYMENT_RESTRICTED');if(Array.isArray(row.items)&&plain(row.items[0])&&row.items[0].kind==='softzeno-native-document-v2')return activation('blocked','INVALID_DOCUMENT');return activation('manual','LEGACY_DRAFT');}
   if(!localAllowed)return activation('manual','DEPLOYMENT_RESTRICTED');
   try{await eligibleActivationSource(sql,scope,false);return activation('eligible','COMPATIBLE_UNUSED_FLOOR');}
   catch(e){if(e instanceof DraftError)return activation('manual',e.code);throw e;}
  });
 }
 /** Explicit enrollment of an unused, compatible floor. Never implicit on GET/open. */
 activate(scope:Scope,input:unknown,newId:()=>string):Promise<{draftId:string;sourceVersion:number}>{
  verifyScope(scope);
  if(!plain(input)||Object.keys(input).length!==3||input.confirm!==true||!validId(input.expectedLayoutId)||!revision(input.expectedVersion)||input.expectedVersion<1)return fail('INVALID_OPERATION');
  return this.prisma.$transaction(async sql=>{
   if(await lockedRow(sql,scope))return fail('DRAFT_SCOPE_CONFLICT');
   const document=await eligibleActivationSource(sql,scope,true);
   if(document.sourceLayoutId!==input.expectedLayoutId||document.sourceVersion!==input.expectedVersion)return fail('SOURCE_CHANGED');
   const draftId=newId();if(!validId(draftId))return fail('INVALID_DRAFT_ID');
   const inserted=await sql.$executeRaw`INSERT INTO "TablesCollaborationDraft" ("id","businessId","outletId","areaId","sourceLayoutId","sourceVersion","revision","items") VALUES (${draftId},${scope.businessId},${scope.outletId},${scope.areaId},${document.sourceLayoutId},${document.sourceVersion},${0},${JSON.stringify([{kind:"softzeno-native-document-v2",document}])}::jsonb)`;
   if(inserted!==1)return fail('DRAFT_CREATE_FAILED');return {draftId,sourceVersion:document.sourceVersion};
  });
 }
 open(scope:Scope,_newId:()=>string):Promise<FullDraft>{
  verifyScope(scope);
  return this.prisma.$transaction(async sql=>{
   const existing=await lockedRow(sql,scope);
   if(existing){const result=decode(existing);await verifySource(sql,scope,existing);await verifyOperationalMembership(sql,scope,result.document);return result;}
   return fail('DRAFT_NOT_FOUND');
  });
 }
 /** Read-only publication preflight: requires the exact current draft revision, never creates a draft. */
 preview(scope:Scope,draftId:string,input:unknown):Promise<Omit<PublicationPreview,'publicationEnabled'> & {draftRevision:number;publicationEnabled:boolean}>{
  verifyScope(scope);
  if(!validId(draftId)||!plain(input)||Object.keys(input).length!==1||!revision(input.expectedRevision))return fail('INVALID_OPERATION');
  const expectedRevision=input.expectedRevision;
  return this.prisma.$transaction(async sql=>{
   const row=await lockedRow(sql,scope);if(!row||row.id!==draftId)return fail('DRAFT_NOT_FOUND');
   if(row.revision!==expectedRevision)return fail('REVISION_CONFLICT');
   const plan=await preparePublication(sql,scope,row);
   return {...plan.preview,draftRevision:row.revision,publicationEnabled:true};
  });
 }
 /** Transactional publication. Caller must authorize layout management and use SERIALIZABLE isolation.
  * Excludes all order/reservation history; only validated names and design geometry may change.
  * Table membership, capacity and operational status are unchanged.
  */
 publish(scope:Scope,draftId:string,input:unknown,newId:()=>string):Promise<{draftId:string;revision:number;sourceVersion:number}>{
  verifyScope(scope);
  if(!validId(draftId)||!plain(input)||Object.keys(input).length!==3||input.confirm!==true||!revision(input.expectedRevision)||!revision(input.expectedSourceVersion))return fail('INVALID_OPERATION');
  const expectedRevision=input.expectedRevision,expectedSourceVersion=input.expectedSourceVersion;
  return this.prisma.$transaction(async sql=>{
   const row=await lockedRow(sql,scope);if(!row||row.id!==draftId)return fail('DRAFT_NOT_FOUND');
   if(row.revision!==expectedRevision||row.sourceVersion!==expectedSourceVersion||row.revision>=2147483647||row.sourceVersion>=2147483647)return fail('REVISION_CONFLICT');
   const plan=await preparePublication(sql,scope,row);
   // Generation fence; existing FK cascade is verified before commit.
   const nextId=newId();if(!validId(nextId)||nextId===draftId)return fail('INVALID_DRAFT_ID');
   for(const t of plan.tables){
    const n=t.name!==undefined?await sql.$executeRaw`UPDATE "RestaurantTable" SET "name"=${t.name},"shape"=${t.shape},"x"=${t.x},"y"=${t.y},"width"=${t.width},"height"=${t.height},"rotation"=${t.rotation},"opacity"=${t.opacity},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${t.id} AND "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId} AND "name"=${t.previousName}`:await sql.$executeRaw`UPDATE "RestaurantTable" SET "shape"=${t.shape},"x"=${t.x},"y"=${t.y},"width"=${t.width},"height"=${t.height},"rotation"=${t.rotation},"opacity"=${t.opacity},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${t.id} AND "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId}`;
    if(n!==1)return fail('SOURCE_CHANGED');
   }
   const canvas=plan.layout.canvas;
   if(await sql.$executeRaw`UPDATE "FloorArea" SET "canvasWidth"=${canvas.width},"canvasHeight"=${canvas.height},"canvasSize"=${canvas.background},"layoutObjects"=${JSON.stringify(plan.layout.objects)}::jsonb,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId} AND "isActive"=true`!==1)return fail('SOURCE_CHANGED');
   if(await sql.$executeRaw`UPDATE "FloorLayout" SET "canvasWidth"=${canvas.width},"canvasHeight"=${canvas.height},"canvasType"=${canvas.background},"layoutJson"=${JSON.stringify(plan.layout)}::jsonb,"version"=${plan.rebased.sourceVersion},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${row.sourceLayoutId} AND "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "version"=${row.sourceVersion} AND "isActive"=true`!==1)return fail('SOURCE_CHANGED');
   if(await sql.$executeRaw`UPDATE "TablesCollaborationDraft" SET "id"=${nextId},"sourceVersion"=${plan.rebased.sourceVersion},"items"=${JSON.stringify([{kind:'softzeno-native-document-v2',document:plan.rebased}])}::jsonb,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${draftId} AND "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId} AND "revision"=${row.revision} AND "sourceVersion"=${row.sourceVersion}`!==1)return fail('REVISION_CONFLICT');
   const moved=await sql.$queryRaw<{count:number}[]>`SELECT count(*)::int AS "count" FROM "TablesCollaborationOperation" WHERE "draftId"=${nextId}`;
   if(moved.length!==1||moved[0].count!==row.revision)return fail('PUBLICATION_RECEIPT_CONFLICT');
   return {draftId:nextId,revision:row.revision,sourceVersion:plan.rebased.sourceVersion};
  });
 }
 commit(scope:Scope,draftId:string,input:unknown):Promise<FullReceipt>{
  verifyScope(scope);
  if(!validId(draftId)||!plain(input)||Object.keys(input).length!==3||!validId(input.operationId)||!revision(input.baseRevision)||!Array.isArray(input.changes)||!input.changes.length||input.changes.length>50)return fail('INVALID_OPERATION');
  const operationId=input.operationId,baseRevision=input.baseRevision,changes=input.changes;
  const requestKey=canonical(input);if(new TextEncoder().encode(requestKey).length>65536)return fail('INVALID_OPERATION');
  return this.prisma.$transaction(async sql=>{
   const row=await lockedRow(sql,scope);if(!row||row.id!==draftId)return fail('DRAFT_NOT_FOUND');
   const current=decode(row);await verifySource(sql,scope,row);await verifyOperationalMembership(sql,scope,current.document);
   const receipts=await sql.$queryRaw<{requestKey:string;revision:number}[]>`SELECT "requestKey","revision" FROM "TablesCollaborationOperation" WHERE "draftId"=${draftId} AND "actorId"=${scope.actorId} AND "operationId"=${operationId}`;
   if(receipts[0]){if(receipts[0].requestKey!==requestKey)return fail('OPERATION_ID_REUSED');return {operationId,revision:receipts[0].revision,duplicate:true};}
   if(baseRevision>current.revision||current.revision>=2147483647)return fail('REVISION_CONFLICT');
   // Stale base revisions are safe only when every touched field's before value still matches.
   const next=applyFullDocumentChanges(current.document,changes),nextRevision=current.revision+1;
   const updated=await sql.$executeRaw`UPDATE "TablesCollaborationDraft" SET "items"=${JSON.stringify([{kind:"softzeno-native-document-v2",document:next}])}::jsonb,"revision"=${nextRevision},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${draftId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId} AND "areaId"=${scope.areaId} AND "revision"=${current.revision}`;
   if(updated!==1)return fail('REVISION_CONFLICT');
   const inserted=await sql.$executeRaw`INSERT INTO "TablesCollaborationOperation" ("draftId","actorId","operationId","requestKey","revision") VALUES (${draftId},${scope.actorId},${operationId},${requestKey},${nextRevision})`;
   if(inserted!==1)return fail('RECEIPT_WRITE_FAILED');return {operationId,revision:nextRevision,duplicate:false};
  });
 }
}

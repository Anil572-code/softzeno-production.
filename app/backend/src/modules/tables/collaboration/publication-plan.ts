import { DraftError, Scope, RecordJson } from './draft-protocol';
import { FullDocument, FullDocumentSource, seedFullDocument, validateFullDocument } from './full-document';
import { buildSoftzenoFloorLayoutV1 } from './codec/floor-layout-contract';
import type { FloorLayoutItem } from './codec/layout-items';
import type { RestaurantTable, FloorCanvasSize, CanvasStyleConfig } from './codec/table-types';
import { isRecord, sameAppearanceJson } from './native-appearance-contract';
import { ITEM_EDIT_MARKER } from './native-floor-contract';
import { ITEM_STYLE_MARKER } from './native-item-style-contract';
import { PRIMITIVE_CREATED } from './native-primitive-contract';

function buildLayout(scope:Scope,document:FullDocument){
 return JSON.parse(JSON.stringify(buildSoftzenoFloorLayoutV1({areaId:scope.areaId,canvas:{canvasSize:document.canvas.background as FloorCanvasSize,canvasWidth:Number(document.canvas.width),canvasHeight:Number(document.canvas.height),gridSize:Number(document.canvas.gridSize),canvasStyle:document.canvas.style as unknown as CanvasStyleConfig},layoutItems:document.items.map(stripItem) as unknown as FloorLayoutItem[],tables:document.tables as unknown as RestaurantTable[]}))) as ReturnType<typeof buildSoftzenoFloorLayoutV1>;
}

// Existing catalogue records are server-owned source data, never client-supplied patches.
// Preserve only the known canonical version and catalogue metadata for entities whose
// normalized design is unchanged (table translation is allowed). Refuse stale semantic
// mirrors, linked metadata changes, visual edits, and unknown metadata loss.
function sourceAwareLayout(scope:Scope,document:FullDocument,source:FullDocumentSource,original:FullDocument){
 const layout=buildLayout(scope,document);
 const raw=source.layout?.layoutJson;
 if(!isRecord(raw))return layout;
 if(isRecord(raw.metadata)&&raw.metadata.canonicalCatalogueDesignSystemVersion==='1.0.0'&&isRecord(layout.metadata)){
  layout.metadata={...layout.metadata,canonicalCatalogueDesignSystemVersion:'1.0.0'};
 }
 const baselineTables=new Map(original.tables.map(t=>[t.id,t]));
 const draftTables=new Map(document.tables.map(t=>[t.id,t]));
 const baselineItems=new Map(original.items.map(t=>[t.id,t]));
 const draftItems=new Map(document.items.map(t=>[t.id,t]));
 const carry=(family:'tableVisuals'|'zones'|'objects',rows:unknown)=>{
  if(!Array.isArray(rows))return;
  const id=family==='tableVisuals'?'tableId':'id';
  const prior=new Map(rows.filter(isRecord).map(t=>[t[id],t]));
  for(const v of layout[family]){
   const projected=v as unknown as Record<string,unknown>,old=prior.get(projected[id]);
   if(!old||!isRecord(old.metadata))continue;
   const meta=old.metadata;
   const catalogue=meta.restaurantCatalogue;
   const geometry=meta.editorGeometry;
   if(catalogue===undefined&&geometry===undefined)continue;
   const before=family==='tableVisuals'?baselineTables.get(projected[id] as string):baselineItems.get(projected[id] as string);
   const after=family==='tableVisuals'?draftTables.get(projected[id] as string):draftItems.get(projected[id] as string);
   if(!before||!after)continue;
   // Never guess how an edited catalogue's sizing, material or canonical overrides should change.
   const translationOnly=family==='tableVisuals'&&sameAppearanceJson({...before,x:after.x,y:after.y},after);
   if(!translationOnly&&!sameAppearanceJson(before,after))continue;
   if(catalogue!==undefined&&(!isRecord(catalogue)||catalogue.version!==1||typeof catalogue.familyId!=='string'||typeof catalogue.variantId!=='string'||catalogue.variantKey!==`${catalogue.familyId}:${catalogue.variantId}`))continue;
   // Only standalone catalogue tables may translate. Linked/preset entities are copied only unchanged.
   if(!sameAppearanceJson(before,after)&&isRecord(catalogue)&&(catalogue.link!=null||catalogue.presetId!=null||catalogue.presetChildKey!=null))continue;
   let nextGeometry:Record<string,unknown>|undefined;
   if(geometry!==undefined){
    const keys=['x','y','width','height','rotation'];
    if(family!=='tableVisuals'||!isRecord(geometry)||Object.keys(geometry).length!==keys.length||!keys.every(k=>typeof geometry[k]==='number'&&geometry[k]===before[k]))continue;
    nextGeometry=Object.fromEntries(keys.map(k=>[k,after[k]]));
   }
   projected.metadata={...(isRecord(projected.metadata)?projected.metadata:{}),...(catalogue!==undefined?{restaurantCatalogue:catalogue}:{}),...(nextGeometry?{editorGeometry:nextGeometry}:{})};
  }
 };
 carry('tableVisuals',raw.tableVisuals??raw.tables);
 carry('zones',raw.zones);carry('objects',raw.objects);
 layout.tables=layout.tableVisuals;
 return layout;
}
/** Enrollment stays conservative: preserving an existing catalogue is not the same
 * as supporting every future catalogue edit. Existing drafts may publish compatible
 * translations, but do not enroll new catalogue-bearing floors yet. */
export function requiresCatalogueEditingSupport(source:FullDocumentSource):boolean {
 const raw=source.layout?.layoutJson;if(!isRecord(raw))return false;
 return ['tableVisuals','tables','zones','objects'].some(key=>Array.isArray(raw[key])&&(raw[key] as unknown[]).some(v=>isRecord(v)&&isRecord(v.metadata)&&(v.metadata.restaurantCatalogue!==undefined||v.metadata.editorGeometry!==undefined)));
}

export type ProjectionBlocker = 'INVALID_PUBLICATION_NAME'|'DUPLICATE_PUBLICATION_NAME'|'CAPACITY_REQUIRES_RECONCILIATION'|'UNSUPPORTED_CANVAS'|'TABLE_PROJECTION_LOSS'|'ITEM_PROJECTION_LOSS'|'CANVAS_PROJECTION_LOSS'|'PROJECTION_REJECTED'|'SOURCE_METADATA_REQUIRES_RECONCILIATION';
export type PublicationPreview = { sourceVersion:number; tableCount:number; itemCount:number; projectionReady:boolean; blockers:ProjectionBlocker[]; publicationEnabled:false };
const canvasSizes:readonly string[]=['square','standard','wide','tall','custom'];
const stripItem=(item:RecordJson):RecordJson=>{const result={...item};delete result[ITEM_EDIT_MARKER];delete result[ITEM_STYLE_MARKER];delete result[PRIMITIVE_CREATED];return result;};
const sameCollection=(a:RecordJson[],b:RecordJson[])=>{const byId=new Map(b.map(x=>[x.id,x]));return a.length===b.length&&a.every(x=>sameAppearanceJson(x,byId.get(x.id)));};
// The native draft does not capture every source semantic metadata field. Fail closed rather than infer missing catalogue/link data.
function unmodelledSourceMetadata(raw:unknown,projected:unknown):boolean {
 if(!isRecord(raw)||!isRecord(projected))return true;
 const top=['version','canvas','zones','tableVisuals','tables','objects','layoutObjects','metadata'];
 if(Object.keys(raw).some(k=>!top.includes(k)))return true;
 if(raw.metadata!==undefined&&(!isRecord(raw.metadata)||Object.keys(raw.metadata).some(k=>!['source','contract','savedAt','canonicalCatalogueDesignSystemVersion'].includes(k))))return true;
 if(isRecord(raw.metadata)&&raw.metadata.canonicalCatalogueDesignSystemVersion!==undefined&&(!isRecord(projected.metadata)||raw.metadata.canonicalCatalogueDesignSystemVersion!==projected.metadata.canonicalCatalogueDesignSystemVersion))return true;
 if(raw.metadata!==undefined&&isRecord(raw.metadata)&&(raw.metadata.source!=='softzeno-tables-editor'||raw.metadata.contract!=='SoftzenoFloorLayoutV1'))return true;
 const canvas=projected.canvas;if(!isRecord(raw.canvas)||!isRecord(canvas)||Object.keys(raw.canvas).some(k=>!(k in canvas)))return true;
 if(raw.tables!==undefined&&raw.tableVisuals!==undefined&&!sameAppearanceJson(raw.tables,raw.tableVisuals))return true;
 for(const family of ['zones','objects','tableVisuals'] as const){
  const before=family==='tableVisuals'?raw.tableVisuals??raw.tables??[]:raw[family];const after=projected[family];
  if(!Array.isArray(before)||!Array.isArray(after))return true;
  const id=family==='tableVisuals'?'tableId':'id';const byId=new Map(after.filter(isRecord).map(v=>[v[id],v]));
  for(const row of before){
   if(!isRecord(row))return true;const next=byId.get(row[id]);
   // For deleted independent objects, the verified draft lifecycle defines the deletion; unknown metadata is still a blocker.
   if(row.metadata!==undefined&&(!isRecord(row.metadata)||Object.keys(row.metadata).some(k=>!next||!isRecord(next.metadata)||!(k in next.metadata)||k==='restaurantCatalogue'&&!sameAppearanceJson(row.metadata && isRecord(row.metadata)?row.metadata[k]:undefined,next.metadata[k]))))return true;
   if(next&&Object.keys(row).some(k=>k!=='metadata'&&!(k in next)))return true;
  }
 }
 return false;
}
/** Read-only projection proof. The output is not an authorization to publish. No operational write is performed. */
export function previewPublication(scope:Scope,document:FullDocument,source:FullDocumentSource):PublicationPreview {
 validateFullDocument(document);
 if(document.areaId!==scope.areaId||source.area.id!==scope.areaId||source.area.businessId!==scope.businessId||source.area.outletId!==scope.outletId)throw new DraftError('INVALID_SCOPE');
 if(!source.layout||source.layout.id!==document.sourceLayoutId||source.layout.version!==document.sourceVersion)throw new DraftError('SOURCE_CHANGED');
 const original=seedFullDocument(scope,source);
 const blockers=new Set<ProjectionBlocker>();
 const result=():PublicationPreview=>({sourceVersion:document.sourceVersion,tableCount:document.tables.length,itemCount:document.items.length,projectionReady:blockers.size===0,blockers:[...blockers],publicationEnabled:false});
 const byId=new Map(document.tables.map(t=>[t.id,t]));
 if(source.tables.length!==byId.size)throw new DraftError('SOURCE_CHANGED');
 const seen=new Set<unknown>();
 const nameCounts=new Map<string,number>();
 for(const t of document.tables){const key=String(t.name).trim().toLowerCase();nameCounts.set(key,(nameCounts.get(key)??0)+1);}
 const projectedRows=source.tables.map(row=>{
  if(!isRecord(row)||row.areaId!==scope.areaId||row.businessId!==scope.businessId||row.outletId!==scope.outletId||seen.has(row.id))throw new DraftError('SOURCE_CHANGED');
  seen.add(row.id);const table=byId.get(row.id as string);if(!table||table.seats!==(row.seats??row.capacity))throw new DraftError('SOURCE_CHANGED');
  if(row.name!==table.name){
   if(typeof table.name!=='string'||!table.name.length||table.name.length>40||table.name!==table.name.trim()||/[\x00-\x1f\x7f]/.test(table.name))blockers.add('INVALID_PUBLICATION_NAME');
   if((nameCounts.get(String(table.name).trim().toLowerCase())??0)>1)blockers.add('DUPLICATE_PUBLICATION_NAME');
  }
  // Unlike effective seats alone, the publication boundary requires both persisted capacity columns to agree.
  if(row.seats!==table.seats||row.capacity!==table.seats)blockers.add('CAPACITY_REQUIRES_RECONCILIATION');
  return {...row,name:table.name,shape:table.shape,x:table.x,y:table.y,width:table.width,height:table.height,rotation:table.rotation,opacity:table.opacity};
 });
 if(!canvasSizes.includes(String(document.canvas.background))){blockers.add('UNSUPPORTED_CANVAS');return result();}
 try {
  // Reuse the production codec, not a second bespoke persistence format. Preserve embedded object data for the proof.
  const layout=sourceAwareLayout(scope,document,source,original);
  if(unmodelledSourceMetadata(source.layout.layoutJson,layout))blockers.add('SOURCE_METADATA_REQUIRES_RECONCILIATION');
  const restored=seedFullDocument(scope,{area:source.area,layout:{...source.layout,canvasType:String(document.canvas.background),canvasWidth:layout.canvas.width,canvasHeight:layout.canvas.height,layoutJson:JSON.parse(JSON.stringify(layout))},tables:projectedRows});
  if(!sameCollection(document.tables,restored.tables))blockers.add('TABLE_PROJECTION_LOSS');
  if(!sameAppearanceJson(document.items.map(stripItem),restored.items))blockers.add('ITEM_PROJECTION_LOSS');
  if(!sameAppearanceJson(document.canvas,restored.canvas))blockers.add('CANVAS_PROJECTION_LOSS');
 }catch{blockers.add('PROJECTION_REJECTED');}
 return result();
}

// A normalization round trip proves the draft is representable, but it does not prove that
// the original raw source was fully represented. Check every original value against the
// freshly seeded baseline before permitting replacement. Added defaults are harmless;
// lost or altered source values are not. Compare only top-level collections by identity.
function represented(before:unknown,after:unknown):boolean {
 if(Array.isArray(before))return Array.isArray(after)&&before.length===after.length&&before.every((v,i)=>represented(v,after[i]));
 if(isRecord(before))return isRecord(after)&&Object.keys(before).every(k=>Object.prototype.hasOwnProperty.call(after,k)&&represented(before[k],after[k]));
 return sameAppearanceJson(before,after);
}
function sourceRepresented(raw:unknown,baseline:unknown):boolean {
 if(!isRecord(raw)||!isRecord(baseline))return false;
 for(const [key,value] of Object.entries(raw)){
  if(key==='metadata'){
   if(!isRecord(value)||!isRecord(baseline.metadata))return false;
   const {savedAt,...rest}=value;if(!represented(rest,baseline.metadata))return false;
  }else if(['zones','objects','tables','tableVisuals','layoutObjects'].includes(key)){
   const target=baseline[key];if(!Array.isArray(value)||!Array.isArray(target)||value.length!==target.length)return false;
   const id=key==='tables'||key==='tableVisuals'?'tableId':'id';const byId=new Map(target.filter(isRecord).map(x=>[x[id],x]));
   if(byId.size!==target.length||new Set(value.filter(isRecord).map(v=>v[id])).size!==value.length||!value.every(v=>isRecord(v)&&represented(v,byId.get(v[id]))))return false;
  }else if(!represented(value,baseline[key]))return false;
 }
 return true;
}
/** Internal transaction input. Does not authorize publication or change the source. */
export function buildPublicationWritePlan(scope:Scope,document:FullDocument,source:FullDocumentSource){
 const preview=previewPublication(scope,document,source);
 if(!preview.projectionReady||!source.layout)throw new DraftError('PUBLICATION_PROJECTION_BLOCKED');
 const original=seedFullDocument(scope,source);const baseline=sourceAwareLayout(scope,original,source,original);
 if(!sourceRepresented(source.layout.layoutJson,baseline))throw new DraftError('PUBLICATION_SOURCE_LOSS');
 const raw=source.layout.layoutJson;
 if(!isRecord(raw)||!Array.isArray(raw.objects)||!(source.area.layoutObjects===null&&raw.objects.length===0||sameAppearanceJson(source.area.layoutObjects,raw.objects)))throw new DraftError('PUBLICATION_SOURCE_LOSS');
 if(document.sourceVersion>=2147483647)throw new DraftError('REVISION_CONFLICT');
 const layout=sourceAwareLayout(scope,document,source,original);
 if(!Number.isInteger(layout.canvas.width)||!Number.isInteger(layout.canvas.height))throw new DraftError('PUBLICATION_PROJECTION_BLOCKED');
 const originalNames=new Map(source.tables.filter(isRecord).map(t=>[t.id,t.name]));
 const tables=document.tables.map(t=>({id:String(t.id),...(originalNames.get(t.id)!==t.name?{name:String(t.name),previousName:String(originalNames.get(t.id))}:{}),shape:String(t.shape),x:Number(t.x),y:Number(t.y),width:Number(t.width),height:Number(t.height),rotation:Number(t.rotation),opacity:Number(t.opacity)}));
 // Keep the exact persisted draft, including tombstones and canonical operation metadata.
 const rebased={...document,sourceVersion:document.sourceVersion+1};validateFullDocument(rebased);
 return {layout,tables,rebased,preview};
}

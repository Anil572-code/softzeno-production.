import {ITEM_STYLE_MARKER,readItemStyle,validStyleTransition,validStyleGroup,withItemStyle} from './native-item-style-contract';
import { ITEM_EDIT_MARKER,itemKind,validItemTransition,validItemField,validCanvasPresentation,validCanvasTransition } from './native-floor-contract';
import { sameAppearanceJson } from './native-appearance-contract';
import { applyNativeStructure } from './native-structure-persistence';
import { applyNativeLabel } from './native-label-persistence';
import { applyNativeSeating } from './native-seating-persistence';
import { applyNativeAppearance } from './native-appearance-persistence';
import { DraftError, RecordJson, Scope, validId, validateItems, validatePatch } from './draft-protocol';
import { normalizeSoftzenoFloorLayout, layoutItemsFromSoftzenoLayout, tableVisualSettingsFromSoftzenoLayout, canvasConfigFromSoftzenoLayout } from './codec/floor-layout-contract';

/** Versioned design-only document. Never store live POS status or camera/selection in this document. */
import {PRIMITIVE_CREATED,MAX_RETIRED_ITEMS,validPrimitiveId,readPrimitive,primitiveTransition} from './native-primitive-contract';
export type FullDocument = { retiredItemIds?:string[]; schemaVersion: 2; areaId: string; sourceLayoutId: string | null; sourceVersion: number; canvas: RecordJson; tables: RecordJson[]; items: RecordJson[] };
export type FullDocumentSource = { area: { id: string; businessId: string; outletId: string; canvasWidth: number; canvasHeight: number; canvasSize: string; layoutObjects: unknown }; layout: { id: string; version: number; canvasWidth: number; canvasHeight: number; canvasType: string; layoutJson: unknown } | null; tables: unknown[] };
const fail = (code: string): never => { throw new DraftError(code); };
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) && [Object.prototype,null].includes(Object.getPrototypeOf(v));
const own = (v: object,k: string) => Object.prototype.hasOwnProperty.call(v,k);
const safe = (v: unknown, depth = 0): void => { if(depth>24) fail('INVALID_DOCUMENT'); if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return; if(Array.isArray(v)){for(const x of v)safe(x,depth+1);return;} if(!record(v))return fail('INVALID_DOCUMENT'); for(const [k,x] of Object.entries(v)){if(['__proto__','constructor','prototype'].includes(k))fail('INVALID_DOCUMENT');safe(x,depth+1);} };
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const jsonRecord = (v: unknown): RecordJson => { const c:unknown=clone(v);safe(c);if(!record(c))return fail('INVALID_DOCUMENT');return c as RecordJson; };
const shapes = ['round','square','rectangle','oval','capsule','semi-circle'];
const tableFields = ['id','areaId','name','seats','shape','x','y','width','height','rotation','opacity','labelFontSize','labelVisible','labelWeight','labelColor','labelCustomColor','labelShadow','labelLetterSpacing','labelPosition','labelCase','style','visualStyle','material','chairStyle','chairVisible','chairLayout','chairMaterial','chairCustomColor','chairSize','chairOffset','chairTurn','seatingMode','seatingDesign','seatingModel','sideSeating','edgeStyle','surfacePattern','grainIntensity','statusStyle','customColor','zIndex','locked'];
const canvasFields = ['width','height','gridSize','background','style'];
const numeric = (v:unknown,min:number,max:number):v is number => typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const numberOr = (v:unknown,fallback:number) => v===null||v===undefined?fallback:typeof v==='number'&&Number.isFinite(v)?v:fail('INVALID_SOURCE');
function checkTable(t: RecordJson, areaId:string) {
 if(!validId(t.id)||t.areaId!==areaId||Object.keys(t).some(k=>!tableFields.includes(k))||typeof t.name!=='string'||!t.name.trim()||t.name.length>80||!numeric(t.seats,0,50)||!Number.isInteger(t.seats)||!shapes.includes(String(t.shape)))fail('INVALID_TABLE_DOCUMENT');
 // Old data can contain coordinates outside the current editor DTO limits. Preserve, never clamp silently.
 for(const k of ['x','y','width','height','rotation','opacity'])if(!numeric(t[k],-5000,5000))fail('INVALID_TABLE_DOCUMENT');
 if(Number(t.width)<=0||Number(t.height)<=0||!numeric(t.opacity,0,100))fail('INVALID_TABLE_DOCUMENT');
}
export function validateFullDocument(d:FullDocument):void {
 safe(d);if(!record(d)||Object.keys(d).length!==(d.retiredItemIds===undefined?7:8)||!['schemaVersion','areaId','sourceLayoutId','sourceVersion','canvas','tables','items'].every(k=>own(d,k))||d.schemaVersion!==2||!validId(d.areaId)||!(d.sourceLayoutId===null?d.sourceVersion===0:validId(d.sourceLayoutId)&&Number.isInteger(d.sourceVersion)&&d.sourceVersion>0&&d.sourceVersion<=2147483647))fail('INVALID_DOCUMENT');
 if(!record(d.canvas)||Object.keys(d.canvas).some(k=>!canvasFields.includes(k))||!numeric(d.canvas.width,300,5000)||!numeric(d.canvas.height,300,5000)||!numeric(d.canvas.gridSize,4,120)||typeof d.canvas.background!=='string'||!record(d.canvas.style))fail('INVALID_CANVAS');
 if(!Array.isArray(d.tables)||d.tables.length>2000)fail('INVALID_TABLE_DOCUMENT');
 validateItems(d.items,d.areaId);
 const retired=d.retiredItemIds??[];if(!Array.isArray(retired)||retired.length>MAX_RETIRED_ITEMS||retired.some(id=>!validPrimitiveId(id))||new Set(retired).size!==retired.length)fail('INVALID_DOCUMENT');
 const retiredSet=new Set(retired);if(d.items.some(i=>retiredSet.has(String(i.id)))||d.tables.some(t=>retiredSet.has(String(t.id))))fail('INVALID_DOCUMENT');
 for(const item of d.items){if(item[PRIMITIVE_CREATED]!==undefined){const {[PRIMITIVE_CREATED]:created,[ITEM_EDIT_MARKER]:edited,[ITEM_STYLE_MARKER]:styled,...raw}=item;if(created!==true||styled!==undefined||!readPrimitive(raw))fail('INVALID_DOCUMENT');}}

 for(const item of d.items){if(item[ITEM_STYLE_MARKER]!==undefined&&(item[ITEM_STYLE_MARKER]!==true||!readItemStyle(item)))fail('INVALID_DOCUMENT');}
 for(const item of d.items){const type=item.type,marker=item[ITEM_EDIT_MARKER];if(!itemKind(type)||marker!==undefined&&(!Array.isArray(marker)||marker.some(k=>typeof k!=='string'||!validItemField(type,k,item[k]))||new Set(marker).size!==marker.length))fail('INVALID_DOCUMENT');}
 const ids=new Set(d.items.map(i=>i.id));
 for(const t of d.tables){if(!record(t))fail('INVALID_TABLE_DOCUMENT');checkTable(t,d.areaId);if(ids.has(t.id))fail('DUPLICATE_DOCUMENT_ID');ids.add(t.id);}
 if(bytes(d)>4_000_000)fail('DRAFT_TOO_LARGE');
}
/** Hydrate from an authorized, consistent published snapshot. A draft with edits must never be silently reseeded. */
export function seedFullDocument(scope: Scope, s:FullDocumentSource):FullDocument {
 if(![scope.businessId,scope.outletId,scope.areaId,scope.actorId].every(validId)||s.area.id!==scope.areaId||s.area.businessId!==scope.businessId||s.area.outletId!==scope.outletId)fail('INVALID_SCOPE');
 if(!Array.isArray(s.tables)||s.tables.length>2000)fail('DRAFT_TOO_LARGE');
 const raw=s.layout?.layoutJson;
 if(s.layout&&(!validId(s.layout.id)||!Number.isInteger(s.layout.version)||s.layout.version<1||!record(raw)||raw.version!==1||!record(raw.canvas)||!Array.isArray(raw.zones)||!Array.isArray(raw.objects)))fail('UNSUPPORTED_SOURCE');
 if(raw!==undefined)safe(raw);if(s.area.layoutObjects!==undefined)safe(s.area.layoutObjects);
 const rawVisuals=record(raw)?(Array.isArray(raw.tableVisuals)?raw.tableVisuals:Array.isArray(raw.tables)?raw.tables:[]):[];
 const rawVisualIds=new Set<string>();for(const v of rawVisuals){if(!record(v)||!validId(v.tableId??v.id)||String(v.tableId??v.id).length>80||rawVisualIds.has(String(v.tableId??v.id)))fail('INVALID_SOURCE');rawVisualIds.add(String(v.tableId??v.id));}
 const sourceItems = s.layout && record(raw) ? [...raw.zones as unknown[],...raw.objects as unknown[]] : Array.isArray(s.area.layoutObjects)?s.area.layoutObjects:[];
 if(sourceItems.length>2000||bytes(raw??sourceItems)>8_000_000)fail('DRAFT_TOO_LARGE');
 const ids=new Set<string>();for(const item of sourceItems){if(!record(item)||!validId(item.id)||item.id.length>80||ids.has(item.id))return fail('INVALID_SOURCE');ids.add(item.id);}
 const layout=normalizeSoftzenoFloorLayout(raw,{areaId:scope.areaId,canvasWidth:s.layout?.canvasWidth??s.area.canvasWidth,canvasHeight:s.layout?.canvasHeight??s.area.canvasHeight,background:s.layout?.canvasType??s.area.canvasSize,legacyObjects:Array.isArray(s.area.layoutObjects)?s.area.layoutObjects:[]});
 const items=clone(layoutItemsFromSoftzenoLayout(layout,scope.areaId)) as unknown as RecordJson[];
 for(const item of items){delete item[ITEM_EDIT_MARKER];delete item[ITEM_STYLE_MARKER];}
 if(items.length!==ids.size||items.some(i=>!ids.has(String(i.id))))fail('INVALID_SOURCE');
 if(layout.tableVisuals.length!==rawVisualIds.size||layout.tableVisuals.some(v=>!rawVisualIds.has(v.tableId)))fail('INVALID_SOURCE');
 const settings=tableVisualSettingsFromSoftzenoLayout(layout);
 const visualIds=new Set<string>();for(const v of layout.tableVisuals){if(!validId(v.tableId)||visualIds.has(v.tableId))fail('INVALID_SOURCE');visualIds.add(v.tableId);}
 const tableIds=new Set<string>();
 const tables=s.tables.map((t):RecordJson=>{
  if(!record(t)||!validId(t.id)||t.areaId!==scope.areaId||t.businessId!==scope.businessId||t.outletId!==scope.outletId||tableIds.has(t.id)||typeof t.name!=='string')return fail('INVALID_SOURCE');
  tableIds.add(t.id);
  const base={id:t.id,areaId:scope.areaId,name:t.name,seats:numberOr(t.seats??t.capacity,0),shape:shapes.includes(String(t.shape))?t.shape:'rectangle',x:numberOr(t.x,0),y:numberOr(t.y,0),width:Math.max(1,numberOr(t.width,t.width===null?0:12)),height:Math.max(1,numberOr(t.height,t.height===null?0:12)),rotation:numberOr(t.rotation,0),opacity:Math.max(0,Math.min(100,numberOr(t.opacity,t.opacity===null?0:100))),labelFontSize:20};
  const visual=own(settings,t.id)?settings[t.id]:{};
  const merged={...base,...visual,shape:visual.shape??base.shape};
  return jsonRecord(Object.fromEntries(Object.entries(merged).filter(([k])=>tableFields.includes(k))));
 });
 if([...visualIds].some(id=>!tableIds.has(id)))fail('ORPHAN_TABLE_VISUAL');
 const config=canvasConfigFromSoftzenoLayout(layout);
 const document:FullDocument={schemaVersion:2,areaId:scope.areaId,sourceLayoutId:s.layout?.id??null,sourceVersion:s.layout?.version??0,canvas:jsonRecord({width:config.canvasWidth,height:config.canvasHeight,gridSize:layout.canvas.gridSize,background:layout.canvas.background,style:config.canvasStyle}),tables,items};
 validateFullDocument(document);return document;
}
export type FullDocumentChange = { kind:'table'|'item'|'canvas'; id:string; before:RecordJson; after:RecordJson };
const tablePatchFields=['name','x','y','width','height','rotation','opacity'];
function validateTablePatch(p:RecordJson) {
 for(const [k,v] of Object.entries(p)) {
  if(!tablePatchFields.includes(k))fail('INVALID_PATCH');
  if(k==='name'){if(typeof v!=='string'||!v.trim()||v!==v.trim()||v.length>40||/[\x00-\x1f\x7f]/.test(v))fail('INVALID_PATCH');continue;}
  const min=k==='width'||k==='height'?0.25:0,max=k==='rotation'?360:100;
  if(!numeric(v,min,max))fail('INVALID_PATCH');
 }
}
/** Apply one completed action to a private draft, with per-property conflict checks. No lifecycle or operational writes. */
export function applyFullDocumentChanges(document:FullDocument,changes:unknown):FullDocument {
 validateFullDocument(document);safe(changes);if(!Array.isArray(changes)||!changes.length||changes.length>50||bytes(changes)>65536)return fail('INVALID_OPERATION');
 const next=clone(document);const retired=new Set(next.retiredItemIds??[]);const tables=new Map(next.tables.map(t=>[t.id,t]));const items=new Map(next.items.map(i=>[i.id,i]));const seen=new Set<string>();
 for(const change of changes){
  if(!record(change)||Object.keys(change).length!==4||!['kind','id','before','after'].every(k=>own(change,k))||!validId(change.id)||!record(change.before)||!record(change.after))return fail('INVALID_OPERATION');
  const {kind,id}=change;const before=change.before as RecordJson,after=change.after as RecordJson,keys=Object.keys(after);
  if(!keys.length||keys.length>8||Object.keys(before).length!==keys.length||keys.some(k=>!own(before,k)||before[k]===after[k]))fail('INVALID_OPERATION');
  const primitive=kind==='item'&&keys.length===1&&keys[0]==='primitive';
  const itemStyle=kind==='item'&&keys.length===1&&keys[0]==='itemStyle';
  const canvasPresentation=kind==='canvas'&&keys.length===1&&keys[0]==='presentation';
  const structural=kind==='table'&&keys.length===1&&keys[0]==='designStructure';
  const appearance=kind==='table'&&keys.length===1&&keys[0]==='appearance';
  const seating=kind==='table'&&keys.length===1&&keys[0]==='seating';
  const label=kind==='table'&&keys.length===1&&keys[0]==='label';
  if(!primitive&&!itemStyle&&!canvasPresentation&&!structural&&!appearance&&!seating&&!label&&keys.some(k=>[before[k],after[k]].some(v=>v!==null&&typeof v==='object')))fail('INVALID_OPERATION');
  const key=String(kind)+':'+id;if(seen.has(key))fail('INVALID_OPERATION');seen.add(key);
  const target=kind==='table'?tables.get(id):kind==='item'?items.get(id):kind==='canvas'&&id===document.areaId?next.canvas:undefined;
  if(primitive){
   if(!primitiveTransition(before.primitive,after.primitive,id,document.areaId))return fail('INVALID_PATCH');
   if(before.primitive===null){if(target||tables.has(id)||retired.has(id))return fail('PROPERTY_CONFLICT');const raw=jsonRecord(after.primitive);raw[PRIMITIVE_CREATED]=true;next.items.push(raw);items.set(id,raw);continue;}
   if(!target)return fail('ITEM_NOT_FOUND');if(target.locked===true)return fail('ITEM_LOCKED');
   const {[PRIMITIVE_CREATED]:created,[ITEM_EDIT_MARKER]:edited,[ITEM_STYLE_MARKER]:styled,...raw}=target;const current=readPrimitive(raw);
   if(!current||!sameAppearanceJson(current,before.primitive))return fail('PROPERTY_CONFLICT');
   if(after.primitive===null){if(retired.size>=MAX_RETIRED_ITEMS)return fail('DRAFT_TOO_LARGE');retired.add(id);next.retiredItemIds=[...retired];next.items=next.items.filter(i=>i.id!==id);items.delete(id);continue;}
   return fail('INVALID_PATCH');
  }
  if(!target)return fail('ITEM_NOT_FOUND');if(target.locked===true)fail('ITEM_LOCKED');
  if(canvasPresentation){
   if(!validCanvasTransition(before.presentation,after.presentation)||!validCanvasPresentation(after.presentation))fail('INVALID_PATCH');
   if(!sameAppearanceJson({gridSize:target.gridSize,style:target.style},before.presentation))fail('PROPERTY_CONFLICT');
   const presentation=after.presentation as RecordJson;target.gridSize=presentation.gridSize;target.style=presentation.style;continue;
  }
  if(itemStyle){
   if(!validStyleTransition(before.itemStyle,after.itemStyle)||!validStyleGroup(after.itemStyle))return fail('INVALID_PATCH');
   const current=readItemStyle(target);if(!current||!sameAppearanceJson(current,before.itemStyle))return fail('PROPERTY_CONFLICT');
   const styled=withItemStyle(target,after.itemStyle);for(const k of Object.keys(target))delete target[k];Object.assign(target,styled);if(target[PRIMITIVE_CREATED]===true){delete target[ITEM_STYLE_MARKER];const {[PRIMITIVE_CREATED]:created,[ITEM_EDIT_MARKER]:edited,...raw}=target;if(!readPrimitive(raw))return fail('INVALID_PATCH');}else target[ITEM_STYLE_MARKER]=true;continue;
  }
  if(kind==='item'){
   const type=target.type;if(!itemKind(type)||!validItemTransition(type,before,after))return fail('INVALID_PATCH');
   validatePatch(type,after);
   const marker=target[ITEM_EDIT_MARKER];
   if(marker!==undefined&&(!Array.isArray(marker)||marker.some(k=>typeof k!=='string'||!validItemField(type,k,target[k]))||new Set(marker).size!==marker.length))return fail('INVALID_DOCUMENT');
   for(const k of keys){if(!own(target,k)||target[k]!==before[k])fail('PROPERTY_CONFLICT');target[k]=after[k];}
   target[ITEM_EDIT_MARKER]=[...new Set([...(Array.isArray(marker)?marker:[]),...keys])].sort();continue;
  }
  if(structural){applyNativeStructure(target,next.canvas,before.designStructure,after.designStructure);continue;}
  if(appearance){applyNativeAppearance(target,before.appearance,after.appearance);continue;}
  if(seating){applyNativeSeating(target,before.seating,after.seating);continue;}
  if(label){applyNativeLabel(target,before.label,after.label);continue;}
  if(kind==='table')validateTablePatch(after);else if(keys.some(k=>k!=='width'&&k!=='height'&&k!=='gridSize'||!numeric(after[k],k==='gridSize'?4:300,k==='gridSize'?120:5000)||!Number.isInteger(after[k])))fail('INVALID_PATCH');
  for(const k of keys){if(!own(target,k)||target[k]!==before[k])fail('PROPERTY_CONFLICT');target[k]=after[k];}
 }
 const names=new Set<string>();for(const t of next.tables){const name=String(t.name).trim().toLowerCase();if(names.has(name))fail('DUPLICATE_TABLE_NAME');names.add(name);}
 validateFullDocument(next);return next;
}

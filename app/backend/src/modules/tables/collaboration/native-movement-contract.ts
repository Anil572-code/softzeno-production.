import {PRIMITIVE_CREATED,readPrimitive,primitiveTransition} from './native-primitive-contract';
import {ITEM_STYLE_MARKER,readItemStyle,validStyleTransition} from './native-item-style-contract';
import { ITEM_EDIT_MARKER,itemKind,itemTypes,validItemTransition,validItemField,validCanvasPresentation,validCanvasTransition,type ItemView } from './native-floor-contract';
import { validStructureTransition } from './native-structure-contract';
import { nativeStructureMarker } from './native-structure-persistence';
import { isLabelGroup,validLabelTransition } from './native-label-contract';
import { readNativeLabel } from './native-label-persistence';
import { isSeatingGroup, validSeatingTransition } from './native-seating-contract';
import { readNativeSeating } from './native-seating-persistence';
import { isAppearanceGroup, validAppearanceTransition } from './native-appearance-contract';
import { readNativeAppearance } from './native-appearance-persistence';
import { DraftError, validId } from './draft-protocol';
import type { FullDraft } from './full-document-store';
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keysAllowed=['x','y','width','height','rotation'];
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const validAfter=(k:string,v:unknown)=>finite(v)&&v>=(k==='width'||k==='height'?0.25:0)&&v<=(k==='rotation'?360:100);
/** Native design v6: existing table geometry, bounded atomic design groups and draft-only names. Store checks exact source shape, scope, locks, conflicts and receipts. */
export function assertMovementOperation(input:unknown):void {
 if(!record(input)||!Array.isArray(input.changes)||!input.changes.length||input.changes.length>50)throw new DraftError('INVALID_OPERATION');
 for(const change of input.changes){
  if(!record(change)||!['table','item','canvas'].includes(String(change.kind))||!validId(change.id)||!record(change.before)||!record(change.after))throw new DraftError('GEOMETRY_ONLY');
  const before=change.before,after=change.after;const keys=Object.keys(after);
  if(change.kind==='item'){if(keys.length===1&&keys[0]==='primitive'&&Object.keys(before).length===1){if(!primitiveTransition(before.primitive,after.primitive,change.id))throw new DraftError('INVALID_PATCH');continue;}if(keys.length===1&&keys[0]==='itemStyle'&&Object.keys(before).length===1){if(!validStyleTransition(before.itemStyle,after.itemStyle))throw new DraftError('INVALID_PATCH');continue;}if(!itemTypes.some(type=>validItemTransition(type,before,after)))throw new DraftError('INVALID_PATCH');continue;}
  if(change.kind==='canvas'){if(keys.length!==1||keys[0]!=='presentation'||Object.keys(before).length!==1||!validCanvasTransition(before.presentation,after.presentation))throw new DraftError('INVALID_PATCH');continue;}
  if(keys.length===1&&keys[0]==='designStructure'&&Object.keys(before).length===1){if(!validStructureTransition(before.designStructure,after.designStructure))throw new DraftError('INVALID_PATCH');continue;}
  if(keys.length===1&&keys[0]==='name'&&Object.keys(before).length===1){if(typeof before.name!=='string'||typeof after.name!=='string'||!after.name.trim()||after.name!==after.name.trim()||after.name.length>40||/[\x00-\x1f\x7f]/.test(after.name)||before.name===after.name)throw new DraftError('INVALID_PATCH');continue;}
  if(keys.length===1&&keys[0]==='label'&&Object.keys(before).length===1){
   if(!['round','square','rectangle','oval','capsule','semi-circle'].some(shape=>isLabelGroup(before.label,shape)&&isLabelGroup(after.label,shape)&&validLabelTransition(before.label,after.label)))throw new DraftError('INVALID_PATCH');
   continue;
  }
  if(keys.length===1&&keys[0]==='seating'&&Object.keys(before).length===1){
   if(!isSeatingGroup(before.seating)||!isSeatingGroup(after.seating)||!validSeatingTransition(before.seating,after.seating))throw new DraftError('INVALID_PATCH');
   continue;
  }
  if(keys.length===1&&keys[0]==='appearance'&&Object.keys(before).length===1){
   if(!['round','square','rectangle','oval','capsule','semi-circle'].some(shape=>isAppearanceGroup(before.appearance,shape)&&isAppearanceGroup(after.appearance,shape)&&validAppearanceTransition(before.appearance,after.appearance)))throw new DraftError('INVALID_PATCH');
   continue;
  }
  if(!keys.length||keys.length>5||Object.keys(before).length!==keys.length||keys.some(k=>!keysAllowed.includes(k)||!Object.prototype.hasOwnProperty.call(before,k)||!finite(before[k])||!validAfter(k,after[k])))throw new DraftError('GEOMETRY_ONLY');
 }
}
function itemView(item:FullDraft['document']['items'][number]):ItemView {
 const type=item.type,id=item.id,marker=item[ITEM_EDIT_MARKER];
 if(!validId(id)||!itemKind(type)||marker!==undefined&&(!Array.isArray(marker)||marker.some(k=>typeof k!=='string'||!validItemField(type,k,item[k]))||new Set(marker).size!==marker.length))throw new DraftError('INVALID_DOCUMENT');
 const fields:ItemView['fields']={};if(Array.isArray(marker))for(const k of marker){if(typeof k!=='string'||!validItemField(type,k,item[k]))throw new DraftError('INVALID_DOCUMENT');fields[k]=item[k] as number|string;}
 if(item[PRIMITIVE_CREATED]!==undefined){const {[PRIMITIVE_CREATED]:created,[ITEM_EDIT_MARKER]:edited,[ITEM_STYLE_MARKER]:styled,...raw}=item;const primitive=readPrimitive(raw);if(created!==true||styled!==undefined||!primitive)throw new DraftError('INVALID_DOCUMENT');return {id,type,fields,primitive};}
 if(item[ITEM_STYLE_MARKER]!==undefined){const style=readItemStyle(item);if(item[ITEM_STYLE_MARKER]!==true||!style)throw new DraftError('INVALID_DOCUMENT');return {id,type,fields,style};}
 return {id,type,fields};
}
export function movementView(d:FullDraft){const presentation={gridSize:d.document.canvas.gridSize,style:d.document.canvas.style};if(!validCanvasPresentation(presentation))throw new DraftError('INVALID_DOCUMENT');return {items:d.document.items.map(itemView),retiredItemIds:d.document.retiredItemIds??[],presentation,contract:'table-design-v10'  as const,draftId:d.draftId,revision:d.revision,areaId:d.document.areaId,sourceLayoutId:d.document.sourceLayoutId,sourceVersion:d.document.sourceVersion,positions:d.document.tables.map(t=>({id:t.id,name:t.name,shape:t.shape,structure:nativeStructureMarker(t),x:t.x,y:t.y,width:t.width,height:t.height,rotation:t.rotation,appearance:readNativeAppearance(t),seating:readNativeSeating(t),label:readNativeLabel(t)}))};}

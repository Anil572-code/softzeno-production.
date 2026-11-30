import {validId,validateItems} from './draft-protocol';
import {validateFullDocument,type FullDocument} from './full-document';
export type DraftDeleteSummary={id:string;businessId:string;outletId:string;revision:number;leaseActive:boolean;receiptCount:number};
export type DraftDiscardConfirmation={confirmDiscardDraft:true;draftId:string;revision:number};
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=2147483647;
export function parseDraftDiscard(input:unknown):DraftDiscardConfirmation|null|undefined{
 if(input===undefined||input===null||record(input)&&Object.keys(input).length===0)return null;
 if(!record(input)||Object.keys(input).length!==3||input.confirmDiscardDraft!==true||!validId(input.draftId)||!revision(input.revision))return undefined;
 return {confirmDiscardDraft:true,draftId:input.draftId,revision:input.revision};
}
/** Advisory eligibility only. Permanent deletion must recheck all conditions under the floor lock. */
export function floorDeleteEligibility(scope:{businessId:string;outletId:string;isActive:boolean},tableCount:number,drafts:DraftDeleteSummary[]){
 const hardDeleteBlockers:string[]=[];let hardDeleteDraft:{id:string;revision:number;receiptCount:number}|null=null;
 if(tableCount>0)hardDeleteBlockers.push(`${tableCount} table(s)`);
 if(drafts.length>1||drafts.some(d=>d.businessId!==scope.businessId||d.outletId!==scope.outletId||!revision(d.revision)||!revision(d.receiptCount)))hardDeleteBlockers.push('Floor draft scope or integrity could not be verified');
 else if(drafts[0]){const d=drafts[0];if(d.leaseActive)hardDeleteBlockers.push('An editor lease is still active');
  if(d.revision!==d.receiptCount)hardDeleteBlockers.push('Saved draft receipt integrity could not be verified');
  else if(scope.isActive)hardDeleteBlockers.push('Deactivate the floor before deleting its editing draft');
  else if(d.revision>0)hardDeleteDraft={id:d.id,revision:d.revision,receiptCount:d.receiptCount};}
 return {hardDeleteEligible:hardDeleteBlockers.length===0,hardDeleteBlockers,hardDeleteDraft:hardDeleteBlockers.length===0?hardDeleteDraft:null};
}
/** Do not discard floors with table visuals in any retained layout version. Unknown formats fail closed. */
export function designOnlyLayout(v:unknown):boolean{
 return record(v)&&v.version===1&&record(v.canvas)&&Array.isArray(v.zones)&&Array.isArray(v.objects)&&
  (Array.isArray(v.tableVisuals)||Array.isArray(v.tables))&&[v.tableVisuals,v.tables].every(x=>x===undefined||Array.isArray(x)&&x.length===0)&&
  (v.layoutObjects===undefined||Array.isArray(v.layoutObjects)&&v.layoutObjects.every(x=>record(x)&&['block','zone','text','seating','line'].includes(String(x.type))));
}
export function designOnlyDraft(items:unknown,areaId:string,sourceLayoutId:string,sourceVersion:number):boolean{
 try{
  if(!Array.isArray(items))return false;
  if(items.length===1&&record(items[0])&&items[0].kind==='softzeno-native-document-v2'){
   if(Object.keys(items[0]).length!==2)return false;const d=items[0].document as FullDocument;validateFullDocument(d);
   return d.areaId===areaId&&d.sourceLayoutId===sourceLayoutId&&d.sourceVersion===sourceVersion&&d.tables.length===0;
  }
  validateItems(items,areaId);return true;
 }catch{return false;}
}
export type FloorForeignKey={fromTable:string;toTable:string;fromColumns:string[];toColumns:string[]};
/** Fail closed for new/unexpected database relationships, even if the Prisma source model guards passed. */
export function knownFloorForeignKeys(edges:FloorForeignKey[]):boolean{
 const expected=new Set(['"RestaurantTable"|"FloorArea"|areaId|id','"FloorLayout"|"FloorArea"|areaId|id','"TablesCollaborationDraft"|"FloorArea"|areaId|id','"TablesCollaborationOperation"|"TablesCollaborationDraft"|draftId|id']);
 // regclass output may be quoted or public-qualified. Only the exact known public/search-path identities are accepted.
 const normal=(v:string)=>v.startsWith('public.')?v.slice(7):v;
 if(!Array.isArray(edges)||edges.length!==expected.size)return false;
 return edges.every(e=>Array.isArray(e.fromColumns)&&Array.isArray(e.toColumns)&&e.fromColumns.length===1&&e.toColumns.length===1&&expected.delete([normal(e.fromTable),normal(e.toTable),e.fromColumns[0],e.toColumns[0]].join('|')))&&expected.size===0;
}

import {PREMIUM_SEATING_MODELS} from './codec/seating-design-catalog';
import {SEATING_MATERIALS} from './native-seating-contract';
import {readItemStyle} from './native-item-style-contract';
import {isRecord} from './native-appearance-contract';
export const PRIMITIVE_CREATED='nativePrimitiveCreatedV1';
export const MAX_RETIRED_ITEMS=10000;
export const validPrimitiveId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const newId=(v:unknown)=>typeof v==='string'&&(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)||/^editor-v2-(?:add-)?[0-9]{10,16}-[a-z0-9]{1,12}$/.test(v));
const n=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const one=(v:unknown,a:string[])=>typeof v==='string'&&a.includes(v);
const text=(v:unknown)=>typeof v==='string'&&v.length<=120&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
const palette=['emerald','green','sky','blue','violet','amber','orange','red','slate','zinc'];
const common=['id','areaId','type','locked','opacity','zIndex'];
/** Strict plain primitives only. No catalogue, operational or arbitrary nested metadata. */
export function readPrimitive(v:unknown):Record<string,unknown>|null {
 if(!isRecord(v)||!validPrimitiveId(v.id)||!validPrimitiveId(v.areaId)||v.locked===true||v.locked!==undefined&&v.locked!==false||v.opacity!==undefined&&!n(v.opacity,0,100)||v.zIndex!==undefined&&(!n(v.zIndex,-100000,1000000)||!Number.isInteger(v.zIndex)))return null;
 const zone=v.type==='zone'?readItemStyle(v):null;
 const fields=v.type==='text'?['x','y','width','height','rotation','text','fontSize','fontWeight','align','color','background']:v.type==='line'?['label','lineType','x1','y1','x2','y2','thickness','style','color','showLabel','labelSize','arrowStyle']:v.type==='zone'&&zone?['x','y','width','height','rotation',...Object.keys(zone.fields)]:v.type==='seating'?['x','y','width','height','rotation','label','seatingModel','seatingFamily','material','customColor','showLabel','labelSize']:null;
 if(!fields||Object.keys(v).some(k=>v[k]!==undefined&&![...common,...fields].includes(k)))return null;
 if(v.type==='zone'||v.type==='seating'){
  if(!n(v.x,-5000,5000)||!n(v.y,-5000,5000)||!n(v.width,v.type==='seating'?0.25:2,5000)||!n(v.height,v.type==='seating'?0.25:2,5000)||v.rotation!==undefined&&!n(v.rotation,-360,360))return null;
  if(v.type==='zone'){if(!zone||Object.entries(zone.fields).some(([k,value])=>value===null&&v[k]!==undefined))return null;}
  else {const model=PREMIUM_SEATING_MODELS.find(m=>m.value===v.seatingModel);if(!model||model.design!==v.seatingFamily||!text(v.label)||typeof v.material!=='string'||!SEATING_MATERIALS.includes(v.material)||v.customColor!==undefined&&(typeof v.customColor!=='string'||!/^#[a-f0-9]{6}$/i.test(v.customColor))||typeof v.showLabel!=='boolean'||v.labelSize!==undefined&&!n(v.labelSize,7,24))return null;}
 }else if(v.type==='text'){
 if(!n(v.x,-5000,5000)||!n(v.y,-5000,5000)||!n(v.width,2,5000)||!n(v.height,2,5000)||v.rotation!==undefined&&!n(v.rotation,-360,360)||!text(v.text)||!n(v.fontSize,6,160)||!one(v.fontWeight,['medium','bold','black'])||!one(v.align,['left','center','right'])||!one(v.color,palette)||typeof v.background!=='boolean')return null;
 }else if(!text(v.label)||!one(v.lineType,['boundary','divider','walkway','service','queue','entrance-flow','exit-flow','emergency-exit','staff-only','no-entry','pickup-route','washroom-direction','stage-view','custom'])||!['x1','y1','x2','y2'].every(k=>n(v[k],0,100))||!n(v.thickness,1,40)||!one(v.style,['solid','dashed','dotted','double','glow'])||!one(v.color,palette)||v.showLabel!==undefined&&typeof v.showLabel!=='boolean'||v.labelSize!==undefined&&!n(v.labelSize,7,24)||v.arrowStyle!==undefined&&!one(v.arrowStyle,['none','start','end','both']))return null;
 return Object.fromEntries(Object.entries(v).filter(([,value])=>value!==undefined));
}
export function primitiveTransition(before:unknown,after:unknown,id:unknown,area?:string):boolean{
 const a=before===null?null:readPrimitive(before),z=after===null?null:readPrimitive(after);
 if(before!==null&&!a||after!==null&&!z||!a&&!z||[a,z].some(v=>v&&(v.id!==id||area!==undefined&&v.areaId!==area)))return false;
 if(!a)return !!z&&newId(id);
 if(!z)return true;
 return false; // Existing content/style edits need their own verified capture contract.
}

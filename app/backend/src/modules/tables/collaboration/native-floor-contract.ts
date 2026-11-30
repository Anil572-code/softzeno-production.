import type {StyleGroup} from './native-item-style-contract';
// Shared bounded design-only scalar contracts. No arbitrary metadata or operational fields.
import { isRecord,sameAppearanceJson } from './native-appearance-contract';
export const ITEM_EDIT_MARKER='nativeItemEditedFieldsV1';
export const itemTypes=['block','zone','text','seating','line'] as const;
export type ItemKind=typeof itemTypes[number];
export type ItemView={id:string;type:ItemKind;fields:Record<string,number|string>;style?:StyleGroup;primitive?:Record<string,unknown>};
export const itemKind=(v:unknown):v is ItemKind=>typeof v==='string'&&(itemTypes as readonly string[]).includes(v);
const numeric=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const enumValue=(v:unknown,values:readonly string[])=>typeof v==='string'&&values.includes(v);
export function validItemField(type:ItemKind,k:string,v:unknown):v is number|string {
 if(type==='line'&&['x1','y1','x2','y2'].includes(k))return numeric(v,0,100);
 if(type!=='line'&&['x','y'].includes(k))return numeric(v,-5000,5000);
 if(type!=='line'&&['width','height'].includes(k))return numeric(v,type==='seating'?0.25:2,5000);
 if(type!=='line'&&k==='rotation')return numeric(v,-360,360);
 return false;
}
export function validItemTransition(type:ItemKind,before:unknown,after:unknown):boolean {
 if(!isRecord(before)||!isRecord(after))return false;
 const keys=Object.keys(after);
 return keys.length>0&&keys.length<=8&&keys.length===Object.keys(before).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(before,k)&&validItemField(type,k,before[k])&&validItemField(type,k,after[k])&&before[k]!==after[k]);
}
export type CanvasPresentation={gridSize:number;style:{cornerStyle:'rounded'|'sharp'|'soft-rounded'|'large-rounded'|'chamfered';cornerRadius:number;borderStyle:'soft'|'thin'|'none';shadowStyle:'soft'|'elevated'|'flat';surfaceMode:'auto'|'light'|'dark';gridVisible:boolean;gridOpacity:number}};
export function validCanvasPresentation(v:unknown):v is CanvasPresentation {
 if(!isRecord(v)||Object.keys(v).length!==2||!numeric(v.gridSize,4,120)||!Number.isInteger(v.gridSize)||!isRecord(v.style))return false;
 const s=v.style;
 return Object.keys(s).length===7&&enumValue(s.cornerStyle,['rounded','sharp','soft-rounded','large-rounded','chamfered'])&&numeric(s.cornerRadius,0,64)&&enumValue(s.borderStyle,['soft','thin','none'])&&enumValue(s.shadowStyle,['soft','elevated','flat'])&&enumValue(s.surfaceMode,['auto','light','dark'])&&typeof s.gridVisible==='boolean'&&numeric(s.gridOpacity,0.04,0.4);
}
export function validCanvasTransition(before:unknown,after:unknown):boolean{return validCanvasPresentation(before)&&validCanvasPresentation(after)&&!sameAppearanceJson(before,after);}

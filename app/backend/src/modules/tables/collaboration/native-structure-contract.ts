// A shape/reset transition is a single CAS over all affected canonical design groups.
import { applyTableShape,applyTableDesignDefaults,createTableVisualStyleV2,getCompatibleTableDesignModels,NEW_TABLE_STATUS_BOUNDARY_PERCENT,normalizeTableVisualStyleV2 } from './codec/table-design-contract';
import { resolveTableLabelPixelsFromPercent,resolveTableWorldDimensions } from './codec/table-relative-sizing-contract';
import type { TableShape } from './codec/table-types';
import { appearanceGroup,isAppearanceGroup,isRecord,sameAppearanceJson,type AppearanceGroup } from './native-appearance-contract';
import { isLabelGroup,type LabelGroup } from './native-label-contract';
import { isSeatingGroup,type SeatingGroup } from './native-seating-contract';
export const STRUCTURE_MARKER='nativeDesignStructureV1';
const shapes=['round','square','rectangle','oval','capsule','semi-circle'] as const;
export const validShape=(v:unknown):v is TableShape=>typeof v==='string'&&(shapes as readonly string[]).includes(v);
export type StructureMarker={shapeChanges:number;resets:number};
export const validMarker=(v:unknown):v is StructureMarker=>isRecord(v)&&Object.keys(v).length===2&&['shapeChanges','resets'].every(k=>typeof v[k]==='number'&&Number.isInteger(v[k])&&Number(v[k])>=0&&Number(v[k])<=2147483647)&&Number(v.shapeChanges)+Number(v.resets)<=2147483647;
export function readStructureMarker(style:unknown):StructureMarker {const v=isRecord(style)?style[STRUCTURE_MARKER]:undefined;if(v===undefined)return {shapeChanges:0,resets:0};if(!validMarker(v))throw Error('INVALID_STRUCTURE_MARKER');return {...v};}
export type DesignStructure={shape:TableShape;marker:StructureMarker;appearance:AppearanceGroup;label:LabelGroup;seating:SeatingGroup;width:number;height:number;canvasWidth:number;canvasHeight:number};
const positive=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=5000;
export function isDesignStructure(v:unknown):v is DesignStructure {return isRecord(v)&&Object.keys(v).length===9&&validShape(v.shape)&&validMarker(v.marker)&&isAppearanceGroup(v.appearance,v.shape)&&isLabelGroup(v.label,v.shape)&&isSeatingGroup(v.seating)&&v.seating.shape===v.shape&&['width','height','canvasWidth','canvasHeight'].every(k=>positive(v[k]));}
const sides=['top','right','bottom','left'] as const;
// Exact capacity-preserving balance policy used by seating-distribution-command-engine.
function reflow(a:DesignStructure,shape:TableShape):SeatingGroup|null {
 const s=a.seating;if(s.seatingMode==='simple')return {...s,shape};
 if(s.seats>(shape==='semi-circle'?24:48))return null;
 const counts={top:0,right:0,bottom:0,left:0};
 type Side=typeof sides[number];
 const add=(n:number,order:readonly Side[])=>{let i=0;while(n>0){const side=order[i++%order.length];if(counts[side]<12){counts[side]++;n--;}}};
 if(shape==='semi-circle'){counts.top=Math.ceil(s.seats/2);counts.bottom=Math.floor(s.seats/2);}
 else if(shape==='round'||shape==='square')add(s.seats,sides);
 else {const primary:Side[]=a.width>=a.height?['top','bottom']:['right','left'];const secondary:Side[]=a.width>=a.height?['right','left']:['top','bottom'];const first=Math.min(8,s.seats),second=Math.min(4,s.seats-first);add(first,primary);add(second,secondary);add(s.seats-first-second,[...primary,...secondary]);}
 const sideSeating=Object.fromEntries(sides.map(side=>{const old=s.sideSeating?.[side];return [side,{...(old??{design:s.seatingModel,style:s.chairMaterial,size:s.chairSize,distance:s.chairOffset,turn:s.chairTurn}),enabled:counts[side]>0,count:counts[side]}];}));
 const next={...s,shape,sideSeating};return isSeatingGroup(next)?next:null;
}
export function deriveStructure(a:DesignStructure,shape:TableShape,reset:boolean):DesignStructure|null {
 if(!isDesignStructure(a)||!validShape(shape)||reset&&shape!==a.shape||!reset&&shape===a.shape)return null;
 const marker={shapeChanges:a.marker.shapeChanges+(reset?0:1),resets:a.marker.resets+(reset?1:0)};if(!validMarker(marker))return null;
 const visual=normalizeTableVisualStyleV2({version:2,shape:a.shape,...a.appearance.style,label:a.label.label},{shape:a.shape});
 let nextStyle=visual;let label=a.label;let seating=a.seating;
 if(reset){const design=getCompatibleTableDesignModels(shape).includes('classic-dining')?'classic-dining':(getCompatibleTableDesignModels(shape)[0]??'modern-edge');
  nextStyle=applyTableDesignDefaults(createTableVisualStyleV2({shape,material:'natural-oak'}),design);
  // Preserve operational indicators, even when resetting decoration.
  nextStyle={...nextStyle,statusAppearance:{...nextStyle.statusAppearance,thicknessPercent:NEW_TABLE_STATUS_BOUNDARY_PERCENT,showText:visual.statusAppearance.showText,showIcon:visual.statusAppearance.showIcon},label:{...nextStyle.label,showStatus:visual.label.showStatus}};
  const px=resolveTableWorldDimensions(a.width,a.height,a.canvasWidth,a.canvasHeight);
  label={label:nextStyle.label,fields:{labelVisible:true,labelFontSize:resolveTableLabelPixelsFromPercent(nextStyle.label.sizePercent,px.width,px.height),labelWeight:'semibold',labelColor:'auto',labelCustomColor:null,labelShadow:'auto',labelCase:'normal',labelLetterSpacing:-1,labelPosition:nextStyle.label.position},overrideKeys:[]};
 }else{const nextSeats=reflow(a,shape);if(!nextSeats)return null;seating=nextSeats;nextStyle=applyTableShape(visual,shape);label={...label,label:nextStyle.label,fields:{...label.fields,labelPosition:nextStyle.label.position}};}
 const next={...a,shape,marker,appearance:appearanceGroup(nextStyle,reset?[]:a.appearance.overrideKeys),label,seating};
 return isDesignStructure(next)?next:null;
}
export function validStructureTransition(before:unknown,after:unknown):boolean {
 if(!isDesignStructure(before)||!isDesignStructure(after))return false;
 const reset=after.marker.resets===before.marker.resets+1;
 const expected=deriveStructure(before,after.shape,reset);return expected!==null&&sameAppearanceJson(expected,after);
}

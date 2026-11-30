/** Design-only seating contract. Recorded seat count and table shape are immutable. */
import { PREMIUM_SEATING_MODELS } from './codec/seating-design-catalog';
import { isRecord, sameAppearanceJson } from './native-appearance-contract';
export const SEATING_MARKER='nativeAutomaticSeatingV1';
export const SEATING_MATERIALS=["match-table", "walnut", "oak", "rosewood", "dark-wood", "light-wood", "cream-fabric", "beige-fabric", "taupe-fabric", "stone-linen", "ivory-boucle", "grey-fabric", "charcoal-fabric", "navy-fabric", "olive-fabric", "terracotta-fabric", "sage-fabric", "sand-fabric", "linen-white", "black-leather", "brown-leather", "tan-leather", "cognac-leather", "mocha-leather", "camel-leather", "espresso-leather", "matte-black", "charcoal", "white", "chrome-metal", "bronze-metal", "custom-color"] as readonly string[];
export type SeatingGroup={seats:number;shape:string;chairLayout:string;seatingMode:'simple'|'per-side';sideSeating?:SideMap;chairStyle:string;seatingModel:string;seatingDesign:string;chairMaterial:string;chairCustomColor:string|null;chairSize:number;chairOffset:number;chairTurn:string;chairVisible:boolean};
const context=['seats','shape'] as const;
const distribution=['chairLayout','seatingMode'] as const;
const editable=['chairStyle','seatingModel','seatingDesign','chairMaterial','chairCustomColor','chairSize','chairOffset','chairTurn','chairVisible'] as const;
const keys=[...context,...distribution,...editable];
const integer=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const member=(v:unknown,values:readonly string[])=>typeof v==='string'&&values.includes(v);
const sides=['top','right','bottom','left'] as const;
type Side=typeof sides[number];
type SideConfig={enabled:boolean;count:number;design:string;style:string;size:number;distance:number;turn:string;family?:string;model?:string;customColor?:string};
type SideMap=Partial<Record<Side,SideConfig>>;
function validSide(v:unknown):v is SideConfig {
 if(!isRecord(v)||Object.keys(v).some(k=>!['enabled','count','design','style','size','distance','turn','family','model','customColor'].includes(k)))return false;
 const model=PREMIUM_SEATING_MODELS.find(m=>m.value===v.design);
 return !!model&&(v.model===undefined||v.model===model.value)&&(v.family===undefined||v.family===model.design)&&typeof v.enabled==='boolean'&&integer(v.count,0,12)&&(!v.enabled||Number(v.count)>=model.minCount&&Number(v.count)<=Math.min(12,model.maxCount))&&member(v.style,SEATING_MATERIALS)&&integer(v.size,55,180)&&integer(v.distance,0,28)&&member(v.turn,['auto','face-table','rotate-left','rotate-right','flip'])&&(v.customColor===undefined||typeof v.customColor==='string'&&/^#[0-9a-f]{6}$/i.test(v.customColor));
}
function validSides(v:unknown,mode:unknown,shape:unknown,seats:unknown):boolean {
 if(v===undefined)return mode==='simple';
 if(!isRecord(v)||!Object.keys(v).length||Object.keys(v).some(k=>!sides.includes(k as Side))||!Object.values(v).every(validSide))return false;
 if(mode==='simple')return true; // inactive configurations retained, never silently discarded
 let total=0;
 for(const side of sides){const c=v[side] as SideConfig|undefined;if(!c||!c.enabled)continue;if(shape==='semi-circle'&&(side==='left'||side==='right'))return false;total+=c.count;}
 return total===seats;
}
export function isSeatingGroup(v:unknown):v is SeatingGroup {
 if(!isRecord(v)||Object.keys(v).length!==keys.length+(Object.prototype.hasOwnProperty.call(v,'sideSeating')?1:0)||!keys.every(k=>Object.prototype.hasOwnProperty.call(v,k)))return false;
 const model=PREMIUM_SEATING_MODELS.find(m=>m.value===v.seatingModel);
 return !!model&&v.chairStyle===model.value&&v.seatingDesign===model.design&&member(v.seatingMode,['simple','per-side'])&&validSides(v.sideSeating,v.seatingMode,v.shape,v.seats)&&integer(v.seats,0,50)&&member(v.shape,['round','square','rectangle','oval','capsule','semi-circle'])&&member(v.chairLayout,['auto','balanced','top-bottom','all-sides','left-right','one-side','none'])&&member(v.chairMaterial,SEATING_MATERIALS)&&(v.chairCustomColor===null||typeof v.chairCustomColor==='string'&&/^#[0-9a-f]{6}$/i.test(v.chairCustomColor))&&integer(v.chairSize,55,180)&&integer(v.chairOffset,0,28)&&member(v.chairTurn,['auto','face-table','rotate-left','rotate-right','flip'])&&typeof v.chairVisible==='boolean';
}
export function seatingGroup(t:Record<string,unknown>):SeatingGroup|null {
 const g=Object.fromEntries(keys.map(k=>[k,k==='chairCustomColor'?t[k]??null:t[k]]));
 if(t.sideSeating!==undefined&&t.sideSeating!==null){
  if(!isRecord(t.sideSeating))return null;
  if(Object.keys(t.sideSeating).length)g.sideSeating=JSON.parse(JSON.stringify(t.sideSeating));
 }
 return isSeatingGroup(g)?g:null;
}
export function sameSeatingContext(a:SeatingGroup,b:SeatingGroup){return context.every(k=>a[k]===b[k]);}
export function validSeatingTransition(a:SeatingGroup,b:SeatingGroup){
 if(!sameSeatingContext(a,b)||sameAppearanceJson(a,b)||a.sideSeating&&!b.sideSeating)return false;
 if(a.chairLayout!==b.chairLayout)return a.shape==='semi-circle'&&a.seatingMode==='simple'&&b.seatingMode==='simple'&&['one-side','top-bottom','balanced'].includes(b.chairLayout)&&sameAppearanceJson({...a,chairLayout:b.chairLayout},b);
 if(a.seatingMode==='per-side'&&b.seatingMode==='simple')return sameAppearanceJson({...a,seatingMode:'simple'},b);
 return true;
}
export function seatingPatch(g:SeatingGroup){return {chairLayout:g.chairLayout,seatingMode:g.seatingMode,...(g.sideSeating?{sideSeating:g.sideSeating}:{}),chairStyle:g.chairStyle,seatingModel:g.seatingModel,seatingDesign:g.seatingDesign,chairMaterial:g.chairMaterial,chairCustomColor:g.chairCustomColor??undefined,chairSize:g.chairSize,chairOffset:g.chairOffset,chairTurn:g.chairTurn,chairVisible:g.chairVisible};}
export type SeatingView={group:SeatingGroup;persisted:boolean};

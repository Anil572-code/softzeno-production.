import {isRecord,sameAppearanceJson} from './native-appearance-contract';
// Only design fields; no identity, linkage, lifecycle or arbitrary metadata.
export const ITEM_STYLE_MARKER='nativeItemStyleV1';
export type StyledKind='block'|'zone';
export type StyleGroup={type:StyledKind;fields:Record<string,string|number|boolean|null>};
const zoneEnums:Record<string,readonly string[]>={"zoneType":["main-dining","vip-lounge","family","bar","cafe","outdoor","private-cabin","waiting","kitchen","service","staff-only","washroom","cash-billing","buffet","stage-event","smoking","takeaway-pickup","banquet","rooftop","custom","dining","vip"],"color":["emerald","green","sky","blue","violet","amber","orange","red","slate","zinc"],"floorStyle":["transparent","premium-wood","dark-wood","light-wood","classic-oak","dark-walnut","smoked-oak","walnut","rosewood","european-oak","espresso-timber","charred-timber","teak-wood","weathered-teak","premium-decking","herringbone-wood","chevron-wood","parquet-wood","white-marble","black-marble","grey-marble","calacatta-marble","nero-marquina","travertine","warm-limestone","slate-stone","granite","stone-paver","kitchen-tile","ceramic-tile","porcelain-tile","anti-slip-tile","mosaic-tile","hexagon-tile","checker-tile","outdoor-tile","matte-stone-tile","heritage-tile","geometric-inlay-tile","diagonal-inlay-tile","basketweave-tile","encaustic-tile","marble-checker","terrazzo-luxe","walnut-brass-parquet","premium-carpet","vip-carpet","pattern-carpet","charcoal-carpet","burgundy-carpet","navy-carpet","concrete","microcement","warm-microcement","dark-concrete","epoxy-floor","graphite-resin","terrazzo","garden","decking-wood","stone-path","rooftop-concrete","event-floor","stage-black","brass-inlay-floor","custom-color"],"floorPattern":["auto","plain","wide-plank","narrow-plank","herringbone","chevron","parquet","diagonal-plank","grid-tile","large-tile","small-tile","hexagon","mosaic","checker","terrazzo-chips","concrete-noise","carpet-weave","geometric","diamond","stripe","fine-pinstripe","crosshatch","dot-lattice","ribbed-panel","art-deco-fan","luxe-wave","cane-weave","moroccan-tile","arabesque","scallop","velvet-weave","smoked-glass-lines","border-inlay","center-medallion"],"patternScale":["small","medium","large"],"floorTone":["light","balanced","dark","warm","cool"],"shapeStyle":["rectangle","rounded","chamfered","circle","ellipse","triangle"],"cornerMode":["uniform","independent"],"borderStyle":["none","solid","dashed","dotted","double","gold","purple","glass","glow","restricted","staff","vip"],"labelPosition":["center","top-left","top","bottom-left","bottom"],"zonePreset":["custom","dining","vip","circle","triangle","quad","bar","kitchen","pathway"],"borderColor":["emerald","green","sky","blue","violet","amber","orange","red","slate","zinc"]};
const zoneNumbers:Record<string,readonly [number,number]>={"opacity":[0,100],"patternIntensity":[0,100],"patternDirection":[0,359],"patternDensity":[50,180],"patternStrokeWidth":[40,220],"floorBrightness":[0,100],"floorContrast":[0,100],"borderWidth":[0,8],"cornerRadius":[0,80],"cornerTopLeft":[0,80],"cornerTopRight":[0,80],"cornerBottomRight":[0,80],"cornerBottomLeft":[0,80],"labelSize":[8,32],"labelRotation":[0,359]};
const zoneColors=["patternColor", "patternAccentColor", "materialPrimaryColor", "materialSecondaryColor", "customColor"];
const zoneBools=["showLabel", "softShadow"];
const zoneFields=['name',...Object.keys(zoneEnums),...Object.keys(zoneNumbers),...zoneColors,...zoneBools];
const blockFields=['opacity','showLabel','labelSize','customColor','lockAspect'];
const own=(v:object,k:string)=>Object.prototype.hasOwnProperty.call(v,k);
const number=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const hex=(v:unknown)=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v);
const requiredZone=['name','zoneType','color','opacity','showLabel'];
const requiredBlock=['showLabel'];
function validValue(type:StyledKind,k:string,v:unknown):boolean {
 if(v===null)return !(type==='zone'?requiredZone:requiredBlock).includes(k);
 if(type==='block'){
  if(k==='opacity')return number(v,0,100);
  if(k==='labelSize')return number(v,8,22)&&Number.isInteger(v);
  if(k==='customColor')return hex(v);
  return ['showLabel','lockAspect'].includes(k)&&typeof v==='boolean';
 }
 if(k==='name')return typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=80&&!/[\x00-\x1f\x7f]/.test(v);
 if(own(zoneEnums,k))return typeof v==='string'&&zoneEnums[k].includes(v);
 if(own(zoneNumbers,k))return number(v,...zoneNumbers[k]);
 if(zoneColors.includes(k))return hex(v);
 return zoneBools.includes(k)&&typeof v==='boolean';
}
export function validStyleGroup(v:unknown):v is StyleGroup {
 if(!isRecord(v)||Object.keys(v).length!==2||(v.type!=='block'&&v.type!=='zone')||!isRecord(v.fields))return false;
 const type=v.type,keys=type==='zone'?zoneFields:blockFields,fields=v.fields;
 return Object.keys(fields).length===keys.length&&keys.every(k=>own(fields,k)&&validValue(type,k,fields[k]));
}
export function readItemStyle(v:unknown):StyleGroup|null {
 if(!isRecord(v)||(v.type!=='block'&&v.type!=='zone')||v.restaurant!==undefined||isRecord(v.style)&&v.style.restaurantCatalogue!==undefined)return null;
 const keys=v.type==='zone'?zoneFields:blockFields;
 const g={type:v.type,fields:Object.fromEntries(keys.map(k=>[k,v[k]??null]))};return validStyleGroup(g)?g:null;
}
export function validStyleTransition(before:unknown,after:unknown):boolean {
 return validStyleGroup(before)&&validStyleGroup(after)&&before.type===after.type&&!sameAppearanceJson(before,after);
}
export function withItemStyle<T extends object>(item:T,group:StyleGroup):T {
 const next={...item} as Record<string,unknown>;
 for(const [k,v] of Object.entries(group.fields)){if(v===null)delete next[k];else next[k]=v;}
 return next as T;
}

import { normalizeTableVisualStyleV2, type TableVisualStyleV2 } from './codec/table-design-contract';
import { isRecord,sameAppearanceJson,normalizeExistingAppearance } from './native-appearance-contract';
export const LABEL_MARKER='nativeLabelOverrideKeysV1';
export const LABEL_ACTIONS=['label-frame','label-frame-reset','label-visible','label-font-size','label-size-percent','label-weight','label-color','label-custom-color','label-shadow','label-case','label-letter-spacing','label-position','label-contrast','label-show-capacity'] as const;
export const isLabelAction=(v:unknown):v is typeof LABEL_ACTIONS[number]=>typeof v==='string'&&(LABEL_ACTIONS as readonly string[]).includes(v);
const fields=['labelFontSize','labelVisible','labelWeight','labelColor','labelCustomColor','labelShadow','labelCase','labelLetterSpacing','labelPosition'] as const;
export type LabelGroup={label:TableVisualStyleV2['label'];fields:{labelFontSize:number;labelVisible:boolean;labelWeight:string;labelColor:string;labelCustomColor:string|null;labelShadow:string;labelCase:string;labelLetterSpacing:number;labelPosition:string};overrideKeys:string[]};
const member=(v:unknown,a:readonly string[])=>typeof v==='string'&&a.includes(v);
const integer=(v:unknown,lo:number,hi:number)=>typeof v==='number'&&Number.isInteger(v)&&v>=lo&&v<=hi;
export function validLabelKeys(v:unknown):v is string[]{return Array.isArray(v)&&v.length<=LABEL_ACTIONS.length&&v.every(isLabelAction)&&v.every((k,i)=>i===0||v[i-1]<k);}
export function readLabelKeys(style:unknown):string[]{const v=isRecord(style)?style[LABEL_MARKER]:undefined;if(v===undefined)return [];if(!validLabelKeys(v))throw Error('INVALID_LABEL_KEYS');return [...v];}
export function isLabelGroup(v:unknown,shape:unknown):v is LabelGroup{
 if(!isRecord(v)||Object.keys(v).length!==3||!isRecord(v.label)||!isRecord(v.fields)||!validLabelKeys(v.overrideKeys)||!member(shape,['round','square','rectangle','oval','capsule','semi-circle']))return false;
 const f=v.fields;
 if(Object.keys(f).length!==fields.length||!fields.every(k=>Object.prototype.hasOwnProperty.call(f,k)))return false;
 if(!integer(f.labelFontSize,8,72)||typeof f.labelVisible!=='boolean'||!member(f.labelWeight,['medium','semibold','bold','black'])||!member(f.labelColor,['auto','light','dark','gold','emerald','sky','custom'])||!(f.labelCustomColor===null||typeof f.labelCustomColor==='string'&&/^#[0-9a-f]{6}$/i.test(f.labelCustomColor))||!member(f.labelShadow,['auto','soft','strong','none'])||!member(f.labelCase,['normal','uppercase','lowercase','capitalize'])||!integer(f.labelLetterSpacing,-4,12)||!member(f.labelPosition,['center','top','bottom','auto'])||f.labelPosition!==v.label.position)return false;
 const normalized=normalizeTableVisualStyleV2({shape,label:v.label},{shape});
 return sameAppearanceJson(v.label,normalized.label);
}
export function labelGroup(t:Record<string,unknown>):LabelGroup|null{
 const visual=normalizeExistingAppearance(t);
 if(visual.shape!==t.shape)return null;
 const f=Object.fromEntries(fields.map(k=>[k,k==='labelCustomColor'?t[k]??null:t[k]]));
 const group=JSON.parse(JSON.stringify({label:visual.label,fields:f,overrideKeys:readLabelKeys(t.style)}));
 return isLabelGroup(group,t.shape)?group:null;
}
export function labelPatch(g:LabelGroup){return {...g.fields,labelCustomColor:g.fields.labelCustomColor??undefined};}
/** Only the documented field set for one command may change. The marker must reflect that command. */
export function validLabelTransition(a:LabelGroup,b:LabelGroup){
 if(a.label.showStatus!==b.label.showStatus||!a.overrideKeys.every(k=>b.overrideKeys.includes(k))||b.overrideKeys.length-a.overrideKeys.length>1||!b.overrideKeys.length)return false;
 const changes=new Set<string>();
 for(const k of fields)if(!sameAppearanceJson(a.fields[k],b.fields[k]))changes.add('fields.'+k);
 for(const k of ['position','contrast','sizePercent','showCapacity'] as const)if(!sameAppearanceJson(a.label[k],b.label[k]))changes.add('label.'+k);
 const af=a.label.frame,bf=b.label.frame;
 if(!sameAppearanceJson(af,bf)){
  if(!af||!bf)changes.add('label.frame');
  else for(const k of Object.keys(af) as (keyof typeof af)[])if(!sameAppearanceJson(af[k],bf[k]))changes.add('frame.'+k);
 }
 if(!changes.size)return false;
 const allowed:Record<typeof LABEL_ACTIONS[number],readonly string[]>={
 'label-frame':['label.frame','frame.*'],'label-frame-reset':['label.frame'],'label-visible':['fields.labelVisible'],'label-font-size':['fields.labelFontSize','label.sizePercent'],'label-size-percent':['fields.labelFontSize','label.sizePercent'],'label-weight':['fields.labelWeight','frame.fontWeight'],'label-color':['fields.labelColor'],'label-custom-color':['fields.labelColor','fields.labelCustomColor'],'label-shadow':['fields.labelShadow','frame.shadowEnabled','frame.shadowOpacity','frame.shadowBlur'],'label-case':['fields.labelCase'],'label-letter-spacing':['fields.labelLetterSpacing'],'label-position':['fields.labelPosition','label.position'],'label-contrast':['fields.labelColor','label.contrast'],'label-show-capacity':['label.showCapacity']};
 const added=b.overrideKeys.filter(k=>!a.overrideKeys.includes(k));
 return (added.length?added:b.overrideKeys).some(k=>isLabelAction(k)&&[...changes].every(c=>allowed[k].includes(c)||c.startsWith('frame.')&&allowed[k].includes('frame.*'))&&(k!=='label-frame-reset'||bf===undefined)&&(k!=='label-frame'||bf!==undefined));
}
/** Keep the persisted legacy label mirror coherent without discarding unrelated metadata. */
export function labelStyleMirror(style:unknown,g:LabelGroup){
 const old=isRecord(style)?style:{};const oldLabel=isRecord(old.label)?old.label:{};const {customColor:_oldColor,...rest}=oldLabel;
 const f=g.fields;return {...old,label:{...rest,weight:f.labelWeight,color:f.labelColor,...(f.labelCustomColor!==null?{customColor:f.labelCustomColor}:{}),shadow:f.labelShadow,letterSpacing:f.labelLetterSpacing,position:f.labelPosition,case:f.labelCase}};
}

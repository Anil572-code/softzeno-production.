// Atomic design-only appearance group; operational status and label state are excluded.
import { normalizeTableVisualStyleV2, type TableVisualStyleV2 } from './codec/table-design-contract';
export const APPEARANCE_ACTIONS = ['design-model','surface-preset','surface-material','surface-color','surface-finish','surface-pattern','surface-pattern-intensity','surface-pattern-scale','surface-pattern-rotation','edge-profile','edge-material','edge-color','edge-thickness','depth-style','depth-amount','base-model','base-material','base-color','base-visibility','base-size','base-inset','status-indicator','status-boundary-thickness','status-boundary-percent'] as const;
export const APPEARANCE_MARKER = 'nativeAppearanceOverrideKeysV1';
export type AppearanceStyle = Pick<TableVisualStyleV2,'designModel'|'surface'|'edge'|'depth'|'base'|'statusAppearance'>;
export type AppearanceGroup = {style:AppearanceStyle;overrideKeys:string[]};
export const isRecord=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
export const isAppearanceAction=(v:unknown):v is typeof APPEARANCE_ACTIONS[number]=>typeof v==='string'&&(APPEARANCE_ACTIONS as readonly string[]).includes(v);
export function sameAppearanceJson(a:unknown,b:unknown):boolean {
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>sameAppearanceJson(v,b[i]));
 if(!isRecord(a)||!isRecord(b))return false;
 const ak=Object.keys(a).filter(k=>a[k]!==undefined),bk=Object.keys(b).filter(k=>b[k]!==undefined);
 return ak.length===bk.length&&ak.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&sameAppearanceJson(a[k],b[k]));
}
export function validAppearanceKeys(v:unknown):v is string[]{return Array.isArray(v)&&v.length<=APPEARANCE_ACTIONS.length&&v.every(isAppearanceAction)&&v.every((k,i)=>i===0||v[i-1]<k);}
export function readAppearanceKeys(style:unknown):string[]{
 const v=isRecord(style)?style[APPEARANCE_MARKER]:undefined;
 if(v===undefined)return [];
 if(!validAppearanceKeys(v))throw Error('INVALID_APPEARANCE_KEYS');return [...v];
}
export function appearanceGroup(style:TableVisualStyleV2,overrideKeys:string[]):AppearanceGroup {
 const {designModel,surface,edge,depth,base,statusAppearance}=style;
 return JSON.parse(JSON.stringify({style:{designModel,surface,edge,depth,base,statusAppearance},overrideKeys})) as AppearanceGroup;
}
export function isAppearanceGroup(v:unknown,shape:unknown):v is AppearanceGroup {
 if(!isRecord(v)||Object.keys(v).length!==2||!validAppearanceKeys(v.overrideKeys)||!isRecord(v.style)||!['round','square','rectangle','oval','capsule','semi-circle'].includes(String(shape)))return false;
 const s=v.style;
 if(Object.keys(s).length!==6||!['designModel','surface','edge','depth','base','statusAppearance'].every(k=>Object.prototype.hasOwnProperty.call(s,k)))return false;
 for(const k of ['surface','edge','base']){const part=s[k];if(!isRecord(part)||part.color!==undefined&&(typeof part.color!=='string'||!/^#[0-9a-f]{6}$/i.test(part.color)))return false;}
 const normalized=normalizeTableVisualStyleV2({...s,shape},{shape});
 return sameAppearanceJson(v,appearanceGroup(normalized,v.overrideKeys));
}
export function validAppearanceTransition(before:AppearanceGroup,after:AppearanceGroup):boolean {
 const a=before.style.statusAppearance,b=after.style.statusAppearance;
 if(a.showText!==b.showText||a.showIcon!==b.showIcon)return false;
 if(a.indicator!==b.indicator&&!after.overrideKeys.includes('status-indicator'))return false;
 if((a.thickness!==b.thickness||a.thicknessPercent!==b.thicknessPercent)&&!after.overrideKeys.some(k=>k==='status-boundary-thickness'||k==='status-boundary-percent'))return false;
 return !sameAppearanceJson(before.style,after.style)&&before.overrideKeys.every(k=>after.overrideKeys.includes(k))&&after.overrideKeys.length-before.overrideKeys.length<=1&&after.overrideKeys.length>0;
}
export function normalizeExistingAppearance(table:Record<string,unknown>):TableVisualStyleV2 {
 const legacy={shape:table.shape,material:table.material,customColor:table.customColor,edgeStyle:table.edgeStyle,surfacePattern:table.surfacePattern,grainIntensity:table.grainIntensity,statusStyle:table.statusStyle,labelPosition:table.labelPosition,labelColor:table.labelColor};
 return normalizeTableVisualStyleV2(table.visualStyle,legacy);
}

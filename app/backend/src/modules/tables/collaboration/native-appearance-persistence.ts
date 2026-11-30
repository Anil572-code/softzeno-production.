import { DraftError, type RecordJson } from './draft-protocol';
import { APPEARANCE_MARKER, appearanceGroup, isAppearanceGroup, isRecord, normalizeExistingAppearance, readAppearanceKeys, sameAppearanceJson, validAppearanceTransition } from './native-appearance-contract';
export function readNativeAppearance(table:RecordJson){
 const persisted=isRecord(table.style)&&Object.prototype.hasOwnProperty.call(table.style,APPEARANCE_MARKER);
 try {
  const visual=normalizeExistingAppearance(table);
  if(visual.shape!==table.shape)throw Error("APPEARANCE_SHAPE_MISMATCH");
  const group=appearanceGroup(visual,readAppearanceKeys(table.style));
  // Unsupported legacy styling does not disable geometry autosave. Never partially normalize it.
  if(!isAppearanceGroup(group,table.shape))throw Error("INVALID_APPEARANCE");
  return group;
 } catch {if(persisted)throw new DraftError("INVALID_DOCUMENT");return null;}
}
export function applyNativeAppearance(table:RecordJson,before:unknown,after:unknown):void {
 const current=readNativeAppearance(table);
 if(!current||!isAppearanceGroup(before,table.shape)||!isAppearanceGroup(after,table.shape)||!validAppearanceTransition(before,after))throw new DraftError('INVALID_PATCH');
 if(!sameAppearanceJson(current,before))throw new DraftError('PROPERTY_CONFLICT');
 const visualStyle={...normalizeExistingAppearance(table),...after.style};
 const style={...(isRecord(table.style)?table.style:{}),tableVisualV2:visualStyle,[APPEARANCE_MARKER]:after.overrideKeys};
 // JSON clone intentionally removes optional undefined color fields, not unrelated style data.
 const patch=JSON.parse(JSON.stringify({visualStyle,style,material:visualStyle.surface.material,customColor:visualStyle.surface.color,edgeStyle:visualStyle.edge.profile,surfacePattern:visualStyle.surface.pattern,grainIntensity:Math.round(visualStyle.surface.patternIntensity*1.6),statusStyle:visualStyle.statusAppearance.indicator})) as RecordJson;
 if(visualStyle.surface.color===undefined)delete table.customColor;
 Object.assign(table,patch);
}

import { DraftError,type RecordJson } from './draft-protocol';
import { APPEARANCE_MARKER,isRecord,normalizeExistingAppearance,sameAppearanceJson } from './native-appearance-contract';
import { LABEL_MARKER,labelPatch,labelStyleMirror } from './native-label-contract';
import { SEATING_MARKER,seatingPatch } from './native-seating-contract';
import { readNativeAppearance } from './native-appearance-persistence';
import { readNativeLabel } from './native-label-persistence';
import { readNativeSeating } from './native-seating-persistence';
import { STRUCTURE_MARKER,readStructureMarker,isDesignStructure,validStructureTransition,type DesignStructure } from './native-structure-contract';
export function nativeStructureMarker(t:RecordJson){try{const m=readStructureMarker(t.style);if(m.shapeChanges||m.resets){if(!isRecord(t.style)||!Object.prototype.hasOwnProperty.call(t.style,APPEARANCE_MARKER)||!Object.prototype.hasOwnProperty.call(t.style,LABEL_MARKER)||t.style[SEATING_MARKER]!==true)throw Error('INVALID_STRUCTURE_MARKER');}return m;}catch{throw new DraftError('INVALID_DOCUMENT');}}
export function applyNativeStructure(t:RecordJson,canvas:RecordJson,before:unknown,after:unknown){
 if(!isDesignStructure(before)||!isDesignStructure(after)||!validStructureTransition(before,after))throw new DraftError('INVALID_PATCH');
 const current={shape:t.shape,marker:nativeStructureMarker(t),appearance:readNativeAppearance(t),label:readNativeLabel(t),seating:readNativeSeating(t)?.group,width:t.width,height:t.height,canvasWidth:canvas.width,canvasHeight:canvas.height};
 if(!sameAppearanceJson(current,before))throw new DraftError('PROPERTY_CONFLICT');
 const visualStyle={...normalizeExistingAppearance(t),shape:after.shape,...after.appearance.style,label:after.label.label};
 const label=labelPatch(after.label),seating=seatingPatch(after.seating);
 const style={...labelStyleMirror(t.style,after.label),tableVisualV2:visualStyle,[APPEARANCE_MARKER]:after.appearance.overrideKeys,[LABEL_MARKER]:after.label.overrideKeys,[SEATING_MARKER]:true,[STRUCTURE_MARKER]:after.marker};
 if(visualStyle.surface.color===undefined)delete t.customColor;if(label.labelCustomColor===undefined)delete t.labelCustomColor;if(seating.chairCustomColor===undefined)delete t.chairCustomColor;
 Object.assign(t,JSON.parse(JSON.stringify({shape:after.shape,visualStyle,style,...label,...seating,material:visualStyle.surface.material,customColor:visualStyle.surface.color,edgeStyle:visualStyle.edge.profile,surfacePattern:visualStyle.surface.pattern,grainIntensity:Math.round(visualStyle.surface.patternIntensity*1.6),statusStyle:visualStyle.statusAppearance.indicator})));
 // Validate the persisted mirrors, not merely the incoming representation.
 if(!sameAppearanceJson(readNativeAppearance(t),after.appearance)||!sameAppearanceJson(readNativeLabel(t),after.label)||!sameAppearanceJson(readNativeSeating(t)?.group,after.seating))throw new DraftError('INVALID_PATCH');
}

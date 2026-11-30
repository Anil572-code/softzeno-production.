import { DraftError,type RecordJson } from './draft-protocol';
import { isRecord,normalizeExistingAppearance,sameAppearanceJson } from './native-appearance-contract';
import { LABEL_MARKER,isLabelGroup,labelGroup,labelPatch,labelStyleMirror,validLabelTransition } from './native-label-contract';
export function readNativeLabel(t:RecordJson){
 const marked=isRecord(t.style)&&Object.prototype.hasOwnProperty.call(t.style,LABEL_MARKER);
 try{const g=labelGroup(t);if(!g&&marked)throw Error('INVALID_LABEL');return g;}catch{if(marked)throw new DraftError('INVALID_DOCUMENT');return null;}
}
export function applyNativeLabel(t:RecordJson,before:unknown,after:unknown){
 const current=readNativeLabel(t);
 if(!current||!isLabelGroup(before,t.shape)||!isLabelGroup(after,t.shape)||!validLabelTransition(before,after))throw new DraftError('INVALID_PATCH');
 if(!sameAppearanceJson(current,before))throw new DraftError('PROPERTY_CONFLICT');
 const visualStyle={...normalizeExistingAppearance(t),label:after.label};
 const patch=labelPatch(after);if(patch.labelCustomColor===undefined)delete t.labelCustomColor;
 Object.assign(t,JSON.parse(JSON.stringify({...patch,visualStyle,style:{...labelStyleMirror(t.style,after),tableVisualV2:visualStyle,[LABEL_MARKER]:after.overrideKeys}})));
}

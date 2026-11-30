import { DraftError, type RecordJson } from './draft-protocol';
import { isRecord, sameAppearanceJson } from './native-appearance-contract';
import { SEATING_MARKER, isSeatingGroup, seatingGroup, seatingPatch, validSeatingTransition, type SeatingView } from './native-seating-contract';
export function readNativeSeating(t:RecordJson):SeatingView|null {
 const marked=isRecord(t.style)&&Object.prototype.hasOwnProperty.call(t.style,SEATING_MARKER);
 const g=seatingGroup(t);
 if(marked&&(!g||!isRecord(t.style)||t.style[SEATING_MARKER]!==true))throw new DraftError('INVALID_DOCUMENT');
 return g?{group:g,persisted:marked}:null;
}
export function applyNativeSeating(t:RecordJson,before:unknown,after:unknown){
 const current=readNativeSeating(t);
 if(!current||!isSeatingGroup(before)||!isSeatingGroup(after)||!validSeatingTransition(before,after))throw new DraftError('INVALID_PATCH');
 if(!sameAppearanceJson(current.group,before))throw new DraftError('PROPERTY_CONFLICT');
 const patch=seatingPatch(after);if(patch.chairCustomColor===undefined)delete t.chairCustomColor;
 Object.assign(t,JSON.parse(JSON.stringify(patch)),{style:{...(isRecord(t.style)?t.style:{}),[SEATING_MARKER]:true}});
}

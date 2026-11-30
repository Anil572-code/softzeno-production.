import type { RecordJson, Scope } from './draft-protocol';
export type LiveEvent = {kind:'snapshot'; revision:number; items:RecordJson[]} | {kind:'preview'|'commit'; revision:number; itemId:string; patch:RecordJson} | {kind:'heartbeat'};
type Sink = (event:LiveEvent)=>void;
export const roomKey = (scope:Scope,draftId:string) => JSON.stringify([scope.businessId,scope.outletId,scope.areaId,draftId]);
export class LivePilotHub {
  private rooms = new Map<string, {sinks:Set<Sink>; lastPreview:number}>();
  private total=0;
  subscribe(key:string,sink:Sink):()=>void {
    let room=this.rooms.get(key);
    if (this.total>=64 || (room && room.sinks.size>=8)) throw Error('STREAM_LIMIT');
    if (!room) {room={sinks:new Set(),lastPreview:-Infinity};this.rooms.set(key,room);}
    if(room.sinks.has(sink)) throw Error('DUPLICATE_STREAM');
    room.sinks.add(sink);this.total++;
    let closed=false;
    return ()=>{if(closed)return;closed=true;room!.sinks.delete(sink);this.total--;if(!room!.sinks.size)this.rooms.delete(key);};
  }
  publish(key:string,event:LiveEvent,now=Date.now()):boolean {
    const room=this.rooms.get(key);if(!room)return false;
    if(event.kind==='preview'){if(now-room.lastPreview<100)return false;room.lastPreview=now;}
    for(const sink of [...room.sinks]) {try{sink(event);}catch{/* Stream owns cleanup. */}}
    return true;
  }
}

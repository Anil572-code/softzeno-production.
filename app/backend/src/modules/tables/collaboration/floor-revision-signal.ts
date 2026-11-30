/** In-process commit notifications carry no layout data. Every wake is followed by an authorized database read. */
export class FloorRevisionWaitLimit extends Error {}
export class FloorRevisionSignals {
 private waiters=new Map<string,Set<()=>void>>();
 private count=0;
 watch(key:string,signal:AbortSignal,timeoutMs=5000):{promise:Promise<void>;close:()=>void}{
  if(signal.aborted)return {promise:Promise.resolve(),close:()=>{}};
  if(this.count>=128||(this.waiters.get(key)?.size??0)>=16)throw new FloorRevisionWaitLimit("Too many floor revision listeners");
  let finish!:()=>void;
  const promise=new Promise<void>(resolve=>{finish=resolve;});
  const group=this.waiters.get(key)??new Set<()=>void>();this.waiters.set(key,group);
  let closed=false;let timer:ReturnType<typeof setTimeout>;
  const close=()=>{if(closed)return;closed=true;clearTimeout(timer);signal.removeEventListener('abort',close);group.delete(close);this.count--;if(!group.size)this.waiters.delete(key);finish();};
  group.add(close);this.count++;timer=setTimeout(close,timeoutMs);signal.addEventListener('abort',close,{once:true});
  if(signal.aborted)close();return {promise,close};
 }
 notify(key:string){for(const wake of [...(this.waiters.get(key)??[])])wake();}
}
export const floorRevisionSignals=new FloorRevisionSignals();
export const floorRevisionKey=(businessId:string,outletId:string,areaId:string)=>JSON.stringify([businessId,outletId,areaId]);
export function sameWaitRevision(layoutId:string,version:number,actual:{layoutId:string|null;version:number}){return (actual.layoutId??'')===layoutId&&(actual.layoutId===null?0:actual.version)===version;}
/** Register before the initial read, then re-read after wake/timeout. No transaction is held while waiting. */
export async function waitForFloorRevision<T extends {layoutId:string|null;version:number}>(signals:FloorRevisionSignals,key:string,layoutId:string,version:number,signal:AbortSignal,read:()=>Promise<T>,timeoutMs=5000):Promise<T>{
 const waiter=signals.watch(key,signal,timeoutMs);
 try{const initial=await read();if(!sameWaitRevision(layoutId,version,initial)||signal.aborted)return initial;await waiter.promise;if(signal.aborted)return initial;return await read();}finally{waiter.close();}
}

/** Wait without holding a DB transaction. Only changed revisions require a full
 * snapshot; scope and consistency are enforced by the supplied authorized reader. */
export async function waitForEditorSnapshot<T extends {layoutId:string|null;version:number},S>(
 signals:FloorRevisionSignals,key:string,layoutId:string,version:number,signal:AbortSignal,
 read:()=>Promise<T>,snapshot:()=>Promise<S>,timeoutMs=5000,
):Promise<{revision:T;snapshot:S|null}>{
 const revision=await waitForFloorRevision(signals,key,layoutId,version,signal,read,timeoutMs);
 if(signal.aborted||sameWaitRevision(layoutId,version,revision))return {revision,snapshot:null};
 return {revision,snapshot:await snapshot()};
}

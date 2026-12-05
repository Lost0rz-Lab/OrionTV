import {TransientMetadataCache} from "@/utils/transientMetadataCache";
export type MetadataEntry<T>={data?:T;error?:boolean;expiresAt:number};
const hits=new TransientMetadataCache<MetadataEntry<unknown>>(160,6*3600000);
const misses=new TransientMetadataCache<MetadataEntry<unknown>>(80,5*60000);
type Job={controller:AbortController;consumers:number;promise:Promise<MetadataEntry<unknown>>};
const inflight=new Map<string,Job>();
const cancelError=()=>Error("METADATA_CANCELLED");
export function requestTVMetadata<T>(scope:string,key:string,namespace:string,load:(signal:AbortSignal)=>Promise<T|undefined>,signal:AbortSignal):Promise<MetadataEntry<T>>{
 if(signal.aborted)return Promise.reject(cancelError());
 const cacheKey=JSON.stringify([namespace,scope,key]),cached=hits.get(cacheKey)||misses.get(cacheKey);
 if(cached&&cached.expiresAt>Date.now())return Promise.resolve(cached as MetadataEntry<T>);
 let job=inflight.get(cacheKey);
 if(!job){
  if(inflight.size>=32)return Promise.reject(Error("METADATA_BUSY"));
  const controller=new AbortController();
  const created:Job={controller,consumers:0,promise:Promise.resolve({expiresAt:0})};
  created.promise=Promise.resolve().then(()=>{if(controller.signal.aborted)throw cancelError();return load(controller.signal);}).then(data=>{
   if(controller.signal.aborted)throw cancelError();
   const entry={data,expiresAt:Date.now()+(data===undefined?5*60000:6*3600000)};
   (data===undefined?misses:hits).set(cacheKey,entry);return entry;
  }).catch(error=>{
   if(controller.signal.aborted)throw error;
   const entry={error:true,expiresAt:Date.now()+5*60000};misses.set(cacheKey,entry);return entry;
  }).finally(()=>{if(inflight.get(cacheKey)===created)inflight.delete(cacheKey);});
  inflight.set(cacheKey,created);job=created;
 }
 const owned=job;owned.consumers++;
 return new Promise<MetadataEntry<T>>((resolve,reject)=>{
  let settled=false;
  const release=()=>{
   if(settled)return false;settled=true;signal.removeEventListener("abort",cancel);
   if(--owned.consumers===0&&inflight.get(cacheKey)===owned){inflight.delete(cacheKey);owned.controller.abort();}
   return true;
  };
  const cancel=()=>{if(release())reject(cancelError());};
  signal.addEventListener("abort",cancel,{once:true});
  owned.promise.then(entry=>{if(release())resolve(entry as MetadataEntry<T>);},err=>{if(release())reject(err);});
  if(signal.aborted)cancel();
 });
}

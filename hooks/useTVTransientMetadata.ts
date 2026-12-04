import {useEffect,useState} from "react";
import {TransientMetadataCache} from "@/utils/transientMetadataCache";

type Entry<T>={data?:T;error?:boolean;expiresAt:number};
// Bounded session-wide memory cache, separated by metadata namespace and authorization scope.
const sharedHits=new TransientMetadataCache<Entry<unknown>>(160,6*3600000);
const sharedMisses=new TransientMetadataCache<Entry<unknown>>(80,5*60000);
export function useTVTransientMetadata<T>(scope:string,key:string,active:boolean,load:(signal:AbortSignal)=>Promise<T|undefined>,namespace:string){
 const cacheKey=JSON.stringify([namespace,scope,key]);
 const [state,setState]=useState<{scope:string;key:string;entry:Entry<T>}|null>(null);
 const [revision,bump]=useState(0);
 useEffect(()=>{setState(null);},[scope]);
 useEffect(()=>{
   if(!active||!key){setState(null);return;}
   let current=true;let timer:ReturnType<typeof setTimeout>|undefined;
   const c=new AbortController();
   const publish=(entry:Entry<T>)=>{
     if(!current)return;
     setState({scope,key,entry});
     timer=setTimeout(()=>{if(current){setState(null);bump(v=>v+1);}},Math.max(1,entry.expiresAt-Date.now()));
   };
   const hit=(sharedHits.get(cacheKey)||sharedMisses.get(cacheKey)) as Entry<T>|undefined;
   if(hit&&hit.expiresAt>Date.now())publish(hit);
   else {
     setState(null);
     void load(c.signal).then(data=>{
       if(!current)return;
       const entry:Entry<T>={data,expiresAt:Date.now()+(data===undefined?5*60000:6*3600000)};
       if(data===undefined)sharedMisses.set(cacheKey,entry);else sharedHits.set(cacheKey,entry);
       publish(entry);
     }).catch(()=>{
       if(!current)return;
       const entry:Entry<T>={error:true,expiresAt:Date.now()+5*60000};
       sharedMisses.set(cacheKey,entry);publish(entry);
     });
   }
   return()=>{current=false;c.abort();if(timer!==undefined)clearTimeout(timer);};
 },[scope,key,active,load,revision]);
 return active&&state?.scope===scope&&state.key===key&&state.entry.expiresAt>Date.now()?state.entry:undefined;
}

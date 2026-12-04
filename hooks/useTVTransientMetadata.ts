import {useEffect,useRef,useState} from "react";
import {TransientMetadataCache} from "@/utils/transientMetadataCache";

type Entry<T>={data?:T;error?:boolean;expiresAt:number};
// One bounded cache per mounted consumer; no storage writes or work while unfocused.
export function useTVTransientMetadata<T>(scope:string,key:string,active:boolean,load:(signal:AbortSignal)=>Promise<T|undefined>){
 const cache=useRef(new TransientMetadataCache<Entry<T>>(100,6*3600000));
 const misses=useRef(new TransientMetadataCache<Entry<T>>(100,5*60000));
 const [state,setState]=useState<{scope:string;key:string;entry:Entry<T>}|null>(null);
 const [revision,bump]=useState(0);
 useEffect(()=>{cache.current.clear();misses.current.clear();setState(null);},[scope]);
 useEffect(()=>{
   if(!active||!key){cache.current.clear();misses.current.clear();setState(null);return;}
   let current=true;let timer:ReturnType<typeof setTimeout>|undefined;
   const c=new AbortController();
   const publish=(entry:Entry<T>)=>{
     if(!current)return;
     setState({scope,key,entry});
     timer=setTimeout(()=>{if(current){setState(null);bump(v=>v+1);}},Math.max(1,entry.expiresAt-Date.now()));
   };
   const hit=cache.current.get(key)||misses.current.get(key);
   if(hit&&hit.expiresAt>Date.now())publish(hit);
   else {
     setState(null);
     void load(c.signal).then(data=>{
       if(!current)return;
       const entry:Entry<T>={data,expiresAt:Date.now()+(data===undefined?5*60000:6*3600000)};
       if(data===undefined)misses.current.set(key,entry);else cache.current.set(key,entry);
       publish(entry);
     }).catch(()=>{
       if(!current)return;
       const entry:Entry<T>={error:true,expiresAt:Date.now()+5*60000};
       misses.current.set(key,entry);publish(entry);
     });
   }
   return()=>{current=false;c.abort();if(timer!==undefined)clearTimeout(timer);};
 },[scope,key,active,load,revision]);
 return active&&state?.scope===scope&&state.key===key&&state.entry.expiresAt>Date.now()?state.entry:undefined;
}

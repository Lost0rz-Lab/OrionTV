import {useEffect,useState} from "react";
import {MetadataEntry,requestTVMetadata} from "@/services/tvMetadataRequests";

export function useTVTransientMetadata<T>(scope:string,key:string,active:boolean,load:(signal:AbortSignal)=>Promise<T|undefined>,namespace:string){
 const [state,setState]=useState<{scope:string;key:string;entry:MetadataEntry<T>}|null>(null);
 const [revision,bump]=useState(0);
 useEffect(()=>{
  if(!active||!key){setState(null);return;}
  let current=true;let timer:ReturnType<typeof setTimeout>|undefined;
  const controller=new AbortController();
  void requestTVMetadata(scope,key,namespace,load,controller.signal).then(entry=>{
   if(!current)return;
   setState({scope,key,entry});
   timer=setTimeout(()=>{if(current){setState(null);bump(v=>v+1);}},Math.max(1,entry.expiresAt-Date.now()));
  }).catch(()=>{if(current&&!controller.signal.aborted){setState(null);timer=setTimeout(()=>bump(v=>v+1),5000);}});
  return()=>{current=false;controller.abort();if(timer!==undefined)clearTimeout(timer);};
 },[scope,key,active,load,revision,namespace]);
 return active&&state?.scope===scope&&state.key===key&&state.entry.expiresAt>Date.now()?state.entry:undefined;
}

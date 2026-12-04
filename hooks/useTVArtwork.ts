import {useEffect,useRef,useState} from "react";
import {api,MediaArtwork} from "@/services/api";
import {storageConfig} from "@/services/storageConfig";
import {useSettingsStore} from "@/stores/settingsStore";
import {TransientMetadataCache} from "@/utils/transientMetadataCache";

export function useTVArtwork({type,title,year,active}:{type:"movie"|"tv";title:string;year:string;active:boolean}){
  const enabled=useSettingsStore(s=>s.serverConfig?.Capabilities?.mediaArtwork===true);
  const base=useSettingsStore(s=>s.apiBaseUrl);
  const scope=storageConfig.scope;
  const cache=useRef(new TransientMetadataCache<MediaArtwork>(100,6*3600000));
  const misses=useRef(new TransientMetadataCache<true>(100,5*60000));
  const normalizedYear=year.trim().match(/^\d{4}$/)?.[0]||"";
  const key=JSON.stringify([base,scope,type,title,normalizedYear]);
  const [state,setState]=useState<{key:string;data:MediaArtwork}|null>(null);
  useEffect(()=>{cache.current.clear();misses.current.clear();setState(null);},[base,scope,enabled]);
  useEffect(()=>{
    if(!enabled||!active||!title||!normalizedYear)return;
    const hit=cache.current.get(key);
    if(hit){setState({key,data:hit});return;}
    if(misses.current.get(key))return;
    const controller=new AbortController();
    let current=true;
    void api.getMediaArtwork(type,title,normalizedYear,controller.signal).then(data=>{
      if(!current)return;
      if(data.status==="matched"){cache.current.set(key,data);setState({key,data});}
      else misses.current.set(key,true);
    }).catch(()=>{if(current)misses.current.set(key,true);});
    return ()=>{current=false;controller.abort();};
  },[key,enabled,active,type,title,normalizedYear]);
  return enabled&&active&&state?.key===key?state.data:undefined;
}

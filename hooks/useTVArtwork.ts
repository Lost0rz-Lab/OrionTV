import {useCallback} from "react";
import {api,MediaArtwork} from "@/services/api";
import {normalizedMediaYear} from "@/utils/tvMediaIdentity";
import {storageConfig} from "@/services/storageConfig";
import {useSettingsStore} from "@/stores/settingsStore";
import useAuthStore from "@/stores/authStore";
import {useTVTransientMetadata} from "./useTVTransientMetadata";

export function useTVArtwork({type,title,year,active}:{type:"movie"|"tv";title:string;year:string;active:boolean}){
 const enabled=useSettingsStore(s=>s.serverConfig?.Capabilities?.mediaArtwork===true);
 const base=useSettingsStore(s=>s.apiBaseUrl),signedIn=useAuthStore(s=>s.isLoggedIn);
 const scope=JSON.stringify([base,api.sessionScopeKey,storageConfig.scope,signedIn,enabled]);
 const normalizedYear=normalizedMediaYear(year)||"";
 const key=title&&normalizedYear?JSON.stringify([type,title,normalizedYear]):"";
 const load=useCallback(async(signal:AbortSignal)=>{
   const data=await api.getMediaArtwork(type,title,normalizedYear,signal);
   return data.status==="matched"?data:undefined;
 },[type,title,normalizedYear]);
 return useTVTransientMetadata<MediaArtwork>(scope,key,enabled&&signedIn&&active,load,"artwork")?.data;
}

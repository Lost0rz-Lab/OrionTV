import {useCallback} from "react";
import {normalizedMediaYear} from "@/utils/tvMediaIdentity";
import {api,DoubanDetail} from "@/services/api";
import {storageConfig} from "@/services/storageConfig";
import {useSettingsStore} from "@/stores/settingsStore";
import useAuthStore from "@/stores/authStore";
import {useTVTransientMetadata} from "./useTVTransientMetadata";

export function useTVDoubanDetail(id:string|undefined,type:"movie"|"tv",title:string,year:string,active:boolean){
 const enabled=useSettingsStore(s=>s.serverConfig?.Capabilities?.doubanDetail===true);
 const base=useSettingsStore(s=>s.apiBaseUrl),signedIn=useAuthStore(s=>s.isLoggedIn);
 const scope=JSON.stringify([base,api.sessionScopeKey,storageConfig.scope,signedIn,enabled]);
 const key=id?JSON.stringify([id,type,title,year]):"";
 const load=useCallback(async(signal:AbortSignal)=>{
   if(!id)return undefined;
   const data=await api.getDoubanDetail(id,type,"auto",signal);
   if(data.title!==title||(normalizedMediaYear(year)&&normalizedMediaYear(data.year)&&normalizedMediaYear(data.year)!==normalizedMediaYear(year)))throw Error("DOUBAN_IDENTITY_MISMATCH");
   return data;
 },[id,type,title,year]);
 return useTVTransientMetadata<DoubanDetail>(scope,key,enabled&&signedIn&&active,load,"douban");
}

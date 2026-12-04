import {api,DoubanDetail} from "@/services/api";
import {storageConfig} from "@/services/storageConfig";
import {requestTVMetadata} from "./tvMetadataRequests";
export const doubanScope=()=>JSON.stringify([api.sessionScopeKey,storageConfig.scope]);
export const doubanSubjectKey=(id:string,type:"movie"|"tv")=>JSON.stringify([id,type]);
export const loadDoubanSubject=(id:string,type:"movie"|"tv",signal:AbortSignal):Promise<DoubanDetail>=>api.getDoubanDetail(id,type,"auto",signal);
export const requestDoubanSubject=(id:string,type:"movie"|"tv",signal:AbortSignal)=>requestTVMetadata(doubanScope(),doubanSubjectKey(id,type),"douban",s=>loadDoubanSubject(id,type,s),signal);

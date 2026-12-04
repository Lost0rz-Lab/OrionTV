import {api,SearchResult} from "./api";
import {storageConfig} from "./storageConfig";
import {sourceWorkIdentity,validCatalogIdentity} from "@/utils/tvMediaIdentity";
export type CatalogOrigin={id:string;title:string;type:"movie"|"tv"};
export type CatalogAssociation={revision:number;source:string;id:string;title:string;year?:string;type?:"movie"|"tv"};
const associations=new Map<string,CatalogAssociation>();
const requests=new Map<string,{scope:string;origin:CatalogOrigin;expires:number}>();
let sequence=0,activeScope="";
const scope=()=>JSON.stringify([api.sessionScopeKey,storageConfig.scope]);
function prune(){const current=scope();if(current!==activeScope){associations.clear();requests.clear();activeScope=current;}for(const [key,value] of requests)if(value.expires<=Date.now())requests.delete(key);}
const key=(origin:CatalogOrigin)=>JSON.stringify([origin.id,origin.title,origin.type]);
export function catalogOrigin(id:unknown,title:unknown,type:unknown):CatalogOrigin|undefined{
 if(typeof id!=="string"||!/^\d{4,15}$/.test(id)||typeof title!=="string"||!title.trim()||(type!=="movie"&&type!=="tv"))return;
 return {id,title,type};
}
export function readCatalogAssociation(origin:CatalogOrigin|undefined):CatalogAssociation|undefined{
 prune();const item=origin?associations.get(key(origin)):undefined;return item?{...item}:undefined;
}
export function beginCatalogRelink(origin:CatalogOrigin):string{
 prune();const token="relink-"+(++sequence);requests.set(token,{scope:scope(),origin:{...origin},expires:Date.now()+15*60000});
 while(requests.size>12)requests.delete(requests.keys().next().value!);return token;
}
export function readCatalogRelink(token?:string):CatalogOrigin|undefined{
 prune();const entry=token?requests.get(token):undefined;return entry&&entry.scope===scope()?{...entry.origin}:undefined;
}
export function confirmCatalogRelink(token:string,item:SearchResult):boolean{
 const origin=readCatalogRelink(token);
 if(!origin||!item.source||item.source==="douban"||item.id==null||!String(item.id).trim()||!item.title.trim()||!item.episodes?.length)return false;
 const identity=sourceWorkIdentity(item);
 const k=key(origin);associations.delete(k);associations.set(k,{revision:++sequence,source:item.source,id:String(item.id),title:item.title,year:identity?.year,type:identity?.type});
 while(associations.size>64)associations.delete(associations.keys().next().value!);
 requests.delete(token);return true;
}
export function resetCatalogRelink(token:string):boolean{
 const origin=readCatalogRelink(token);if(!origin)return false;associations.delete(key(origin));requests.delete(token);return true;
}

// The selected provider record proves the work identity; it is not a playback-source preference.
// Without reliable year/type evidence, keep the exact record only rather than guess another work.
export function catalogAssociationPolicy(association:CatalogAssociation|undefined){
 const identity=association?validCatalogIdentity(association.title,association.type,association.year,undefined):undefined;
 return {identity,sourceOnly:!!association&&!identity,initialSourcePinned:!!association&&!identity};
}

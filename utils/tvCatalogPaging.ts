export type CatalogProvider="mobile"|"legacy";
export type CatalogEnd="empty"|"limit"|"duplicate"|"reported";
export type CatalogItem={id?:string;title:string;year?:string};
export type Page<T>={list:T[];nextStart?:number;hasMore?:boolean;pagination?:number;provider?:CatalogProvider;endReason?:"empty"|"limit"};
export type CatalogProgress<T>={items:T[];next:number;more:boolean;provider?:CatalogProvider;endReason?:CatalogEnd;noGrowth:number};
export const CATALOG_INITIAL=48;
export const CATALOG_INITIAL_REQUEST_LIMIT=12;
export function catalogAutoFill(count:number,noGrowth:number,requests:number){return noGrowth===1||(count<CATALOG_INITIAL&&requests<CATALOG_INITIAL_REQUEST_LIMIT); }
export function catalogRequestKey(generation:number,start:number,provider?:CatalogProvider){return generation+":"+(provider||"auto")+":"+start;}
export function continueSpecialty<T>(progress:CatalogProgress<T>,channel:string,libreTV:boolean):CatalogProgress<T>{
 if(libreTV&&(channel==="anime"||channel==="documentary")&&progress.provider==="mobile"&&progress.endReason==="empty"){
  return {...progress,provider:"legacy",next:0,more:true,endReason:undefined,noGrowth:0};
 }
 return progress;
}
export function nearCatalogEnd(row:number,totalRows:number){return totalRows>0&&row>=Math.max(0,totalRows-2);}
export function appendCatalogPage<T extends CatalogItem>(previous:CatalogProgress<T>,start:number,page:Page<T>,libreTV:boolean,pageSize=24):CatalogProgress<T>{
 if(!Array.isArray(page.list)||!page.list.every(x=>x&&typeof x.title==="string"&&x.title.trim()))throw Error("INVALID_CATALOG");
 if(page.pagination===2){
  if(!["mobile","legacy"].includes(page.provider||"")||(previous.provider&&page.provider!==previous.provider))throw Error("CATALOG_PROVIDER_CHANGED");
  if(start>0&&!previous.provider)throw Error("CATALOG_CONTRACT_CHANGED");
 }else if(previous.provider)throw Error("CATALOG_CONTRACT_CHANGED");
 const provider=page.pagination===2?page.provider:undefined;
 const next=page.nextStart??start+page.list.length;
 if(!Number.isSafeInteger(next)||next<start||(page.list.length>0&&next===start)||
    (page.pagination===2&&(next-start>pageSize||next-start<page.list.length)))throw Error("INVALID_CATALOG_CURSOR");
 if(page.pagination===2&&(typeof page.hasMore!=="boolean"||
    (page.list.length===0&&(page.hasMore||page.endReason!=="empty"||next!==start))||
    (page.list.length>0&&(page.endReason==="empty"||(page.endReason==="limit")!==(next>480)||page.hasMore!==(next<=480)))))throw Error("INVALID_CATALOG_END");
 // A pinned supplemental provider starts at zero without resetting confirmed items.
 const old=start===0&&!previous.provider?[]:previous.items;
 const identity=(item:T)=>item.id||JSON.stringify([item.title,item.year]);
 const merged=new Map(old.map(item=>[identity(item),item]));
 for(const item of page.list){const key=identity(item);if(!merged.has(key))merged.set(key,item);}
 const items=Array.from(merged.values());
 const noGrowth=items.length===old.length&&page.list.length>0?previous.noGrowth+1:0;
 let endReason:CatalogEnd|undefined;
 if(page.list.length===0)endReason="empty";
 else if(libreTV&&(next>480||page.endReason==="limit"))endReason="limit";
 else if(noGrowth>=2)endReason="duplicate";
 else if(!libreTV&&!(page.hasMore??page.list.length===pageSize))endReason="reported";
 if(page.pagination===2&&page.list.length>0&&page.hasMore===false&&!endReason)throw Error("INVALID_CATALOG_END");
 return {items,next,provider,endReason,noGrowth,more:!endReason};
}

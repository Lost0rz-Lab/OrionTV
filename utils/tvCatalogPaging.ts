export type CatalogProvider="mobile"|"legacy";
export type CatalogEnd="empty"|"limit"|"duplicate"|"reported";
export type CatalogItem={id?:string;title:string;year?:string};
export type Page<T>={list:T[];nextStart?:number;hasMore?:boolean;pagination?:number;provider?:CatalogProvider;endReason?:"empty"|"limit"};
export type CatalogProgress<T>={items:T[];next:number;more:boolean;provider?:CatalogProvider;endReason?:CatalogEnd;noGrowth:number};
export const CATALOG_INITIAL=48;
export function nearCatalogEnd(row:number,totalRows:number){return totalRows>0&&row>=Math.max(0,totalRows-2);}
export function appendCatalogPage<T extends CatalogItem>(previous:CatalogProgress<T>,start:number,page:Page<T>,libreTV:boolean,pageSize=24):CatalogProgress<T>{
 if(!Array.isArray(page.list)||!page.list.every(x=>x&&typeof x.title==="string"&&x.title.trim()))throw Error("INVALID_CATALOG");
 if(page.pagination===2){
  if(!["mobile","legacy"].includes(page.provider||"")||(previous.provider&&page.provider!==previous.provider))throw Error("CATALOG_PROVIDER_CHANGED");
 }else if(previous.provider)throw Error("CATALOG_CONTRACT_CHANGED");
 const provider=page.pagination===2?page.provider:undefined;
 const next=page.nextStart??start+page.list.length;
 if(!Number.isSafeInteger(next)||next<start||(page.list.length>0&&next===start))throw Error("INVALID_CATALOG_CURSOR");
 const old=start===0?[]:previous.items;
 const items=Array.from(new Map([...old,...page.list].map(item=>[item.id||JSON.stringify([item.title,item.year]),item])).values());
 const noGrowth=items.length===old.length&&page.list.length>0?previous.noGrowth+1:0;
 let endReason:CatalogEnd|undefined;
 if(page.list.length===0)endReason="empty";
 else if(libreTV&&(next>480||page.endReason==="limit"))endReason="limit";
 else if(noGrowth>=2)endReason="duplicate";
 else if(!libreTV&&!(page.hasMore??page.list.length===pageSize))endReason="reported";
 if(page.pagination===2&&page.list.length>0&&page.hasMore===false&&!endReason)throw Error("INVALID_CATALOG_END");
 return {items,next,provider,endReason,noGrowth,more:!endReason};
}

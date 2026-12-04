import type {SearchResult} from "../services/api";
import {sourceWorkIdentity,CatalogIdentity} from "./tvMediaIdentity";

export type SearchWork={key:string;item:SearchResult;identity?:CatalogIdentity;sourceCount:number};
const recordKey=(item:SearchResult)=>JSON.stringify([item.source,String(item.id)]);
// Only confirmed title/year/type matches group. Unknown records keep their exact source/id.
export function groupSearchWorks(results:SearchResult[],query:string):SearchWork[]{
  const groups=new Map<string,{work:SearchWork;sources:Set<string>}>();
  const seen=new Set<string>();
  for(const item of results){
    const record=recordKey(item);
    if(seen.has(record))continue;
    seen.add(record);
    const identity=sourceWorkIdentity(item);
    const key=identity?JSON.stringify(["work",identity.title,identity.year,identity.type]):JSON.stringify(["record",record]);
    const existing=groups.get(key);
    if(existing){
      existing.sources.add(item.source);
      existing.work.sourceCount=existing.sources.size;
      // Keep the original selectable source stable during progressive discovery.
      continue;
    }
    groups.set(key,{work:{key,item,identity,sourceCount:1},sources:new Set([item.source])});
  }
  const term=query.trim().toLocaleLowerCase();
  const rank=(work:SearchWork)=>{
    const title=work.item.title.trim().toLocaleLowerCase();
    return title===term?0:term&&title.includes(term)?1:2;
  };
  return Array.from(groups.values(),x=>x.work).sort((a,b)=>rank(a)-rank(b));
}

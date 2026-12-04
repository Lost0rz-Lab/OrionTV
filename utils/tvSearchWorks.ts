import type {SearchResult} from "../services/api";
import {sourceWorkIdentity,CatalogIdentity} from "./tvMediaIdentity";

export type SearchWork={key:string;item:SearchResult;identity?:CatalogIdentity;sourceCount:number};
const recordKey=(item:SearchResult)=>JSON.stringify([item.source,String(item.id)]);
// Only confirmed title/year/type matches group. Unknown records keep their exact source/id.
export function groupSearchWorks(results:SearchResult[],query:string):SearchWork[]{
  const groups=new Map<string,{work:SearchWork;sources:Set<string>}>();
  // Multiple IDs in one source for the same metadata tuple are ambiguous, not interchangeable.
  const tuple=(item:SearchResult)=>{const i=sourceWorkIdentity(item);return i?JSON.stringify(["work",i.title,i.year,i.type]):undefined;};
  const sourceRecords=new Map<string,Set<string>>(),ambiguous=new Set<string>();
  for(const item of results){
    const key=tuple(item);if(!key)continue;
    const sourceKey=JSON.stringify([key,item.source]);
    const ids=sourceRecords.get(sourceKey)||new Set<string>();
    ids.add(String(item.id));sourceRecords.set(sourceKey,ids);
    if(ids.size>1)ambiguous.add(key);
  }
  const seen=new Set<string>();
  for(const item of results){
    const record=recordKey(item);
    if(seen.has(record))continue;
    seen.add(record);
    const candidate=tuple(item);
    const identity=candidate&&!ambiguous.has(candidate)?sourceWorkIdentity(item):undefined;
    const key=identity&&candidate?candidate:JSON.stringify(["record",record]);
    const existing=groups.get(key);
    if(existing){
      existing.sources.add(item.source);
      existing.work.sourceCount=existing.sources.size;
      // Preserve an already playable representative, but never hide a playable result behind an empty one.
      if(!existing.work.item.episodes?.length&&item.episodes?.length)existing.work.item=item;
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

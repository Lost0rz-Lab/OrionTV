export type CatalogIdentity={title:string;type:"movie"|"tv";year:string;doubanId?:string};
// Catalog providers may return a year or a truncated ISO release date.
export function normalizedMediaYear(value:unknown):string|undefined{
  if(typeof value!=="string"&&typeof value!=="number")return;
  const match=String(value).trim().match(/^(\d{4})(?:$|[-/.]\d{1,2}(?:[-/.]\d{0,2})?$)/);
  return match&&match[1]!=="0000"?match[1]:undefined;
}
export function validCatalogIdentity(title:unknown,type:unknown,year:unknown,id:unknown):CatalogIdentity|undefined{
  const normalized=normalizedMediaYear(year);
  if(typeof title!=="string"||!title.trim()||(type!=="movie"&&type!=="tv")||!normalized)return;
  return {title,type,year:normalized,doubanId:typeof id==="string"&&/^\d{4,15}$/.test(id)?id:undefined};
}
// Only explicit category evidence is accepted. Do not infer movie vs series from one episode.
export function explicitMediaType(category?:string):"movie"|"tv"|undefined{
  if(!category)return;
  if(/^(电影|动作片|喜剧片|爱情片|科幻片|恐怖片|剧情片|战争片|犯罪片|惊悚片|悬疑片|动画电影|movie)$/i.test(category.trim()))return "movie";
  if(/^(电视剧|国产剧|香港剧|港剧|台湾剧|台剧|欧美剧|韩国剧|韩剧|日本剧|日剧|泰国剧|海外剧|电视连续剧|tv)$/i.test(category.trim()))return "tv";
}
export function matchesCatalogIdentity(item:{title:string;year?:string;type_name?:string},identity:CatalogIdentity){
  const type=explicitMediaType(item.type_name);
  return item.title===identity.title&&normalizedMediaYear(item.year)===identity.year&&type===identity.type;
}

// A missing year/type never becomes a wildcard. Keep such records separate.
export function sourceWorkIdentity(item:{title:string;year?:string;type_name?:string}):CatalogIdentity|undefined{
  return validCatalogIdentity(item.title,explicitMediaType(item.type_name),item.year,undefined);
}
export function sameSourceWork(a:{title:string;year?:string;type_name?:string},b:{title:string;year?:string;type_name?:string}){
  const identity=sourceWorkIdentity(b);
  return !!identity&&matchesCatalogIdentity(a,identity);
}

// Only the same provider subject and exact title may supply a missing release year.
export function recoverCatalogIdentity(title:unknown,type:unknown,id:unknown,detail:{id?:unknown;title?:unknown;year?:unknown}|undefined){
  if(typeof id!=="string"||!/^\d{4,15}$/.test(id)||!detail||detail.id!==id||detail.title!==title)return;
  return validCatalogIdentity(title,type,detail.year,id);
}

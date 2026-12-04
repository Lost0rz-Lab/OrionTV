export type CatalogIdentity={title:string;type:"movie"|"tv";year:string;doubanId?:string};
export function validCatalogIdentity(title:unknown,type:unknown,year:unknown,id:unknown):CatalogIdentity|undefined{
  if(typeof title!=="string"||!title.trim()||(type!=="movie"&&type!=="tv")||typeof year!=="string"||!/^\d{4}$/.test(year))return;
  return {title,type,year,doubanId:typeof id==="string"&&/^\d{4,15}$/.test(id)?id:undefined};
}
// Only explicit category evidence is accepted. Do not infer movie vs series from one episode.
export function explicitMediaType(category?:string):"movie"|"tv"|undefined{
  if(!category)return;
  if(/^(电影|动作片|喜剧片|爱情片|科幻片|恐怖片|剧情片|战争片|犯罪片|惊悚片|悬疑片|动画电影|movie)$/i.test(category.trim()))return "movie";
  if(/^(电视剧|国产剧|香港剧|港剧|台湾剧|台剧|欧美剧|韩国剧|韩剧|日本剧|日剧|泰国剧|海外剧|电视连续剧|tv)$/i.test(category.trim()))return "tv";
}
export function matchesCatalogIdentity(item:{title:string;year?:string;type_name?:string},identity:CatalogIdentity){
  const type=explicitMediaType(item.type_name);
  return item.title===identity.title&&item.year===identity.year&&type===identity.type;
}

// A missing year/type never becomes a wildcard. Keep such records separate.
export function sourceWorkIdentity(item:{title:string;year?:string;type_name?:string}):CatalogIdentity|undefined{
  return validCatalogIdentity(item.title,explicitMediaType(item.type_name),item.year,undefined);
}
export function sameSourceWork(a:{title:string;year?:string;type_name?:string},b:{title:string;year?:string;type_name?:string}){
  const identity=sourceWorkIdentity(b);
  return !!identity&&matchesCatalogIdentity(a,identity);
}

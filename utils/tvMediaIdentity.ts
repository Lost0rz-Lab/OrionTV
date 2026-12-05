export type CatalogIdentity={title:string;type:"movie"|"tv";year:string;doubanId?:string};

const CN_NUM:Record<string,string>={一:"1",二:"2",三:"3",四:"4",五:"5",六:"6",七:"7",八:"8",九:"9",十:"10"};
export function normalizeMediaTitle(raw:unknown):string{
  if(typeof raw!=="string")return "";
  let s=raw.trim().normalize("NFKC").toLowerCase();
  s=s.replace(/第([一二三四五六七八九十]|\d+)季/g,(_,n)=>` season${CN_NUM[n]||String(Number(n))} `);
  s=s.replace(/\b(?:season|s)\s*0*([1-9]\d*)\b/gi," season$1 ");
  s=s.replace(/[\s:：·•\-—_~～!！?？,，.。'"“”‘’()（）[\]【】《》<>]+/g,"");
  return s;
}
export function sameMediaTitle(a:unknown,b:unknown):boolean{
  if(typeof a!=="string"||typeof b!=="string")return false;
  if(a.trim()===b.trim())return Boolean(a.trim());
  const na=normalizeMediaTitle(a),nb=normalizeMediaTitle(b);
  return Boolean(na)&&na===nb;
}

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
  if(/^(电影|动作片|喜剧片|爱情片|科幻片|恐怖片|剧情片|战争片|犯罪片|惊悚片|悬疑片|动画电影|动画片|记录片|微电影|网络电影|movie)$/i.test(category.trim()))return "movie";
  if(/^(电视剧|国产剧|香港剧|港剧|台湾剧|台剧|欧美剧|韩国剧|韩剧|日本剧|日剧|泰国剧|泰剧|新马泰剧|海外剧|短剧|电视连续剧|连续剧|纪录片|日本动画|国产动漫|欧美动漫|海外动漫|动漫|番剧|综艺|大陆综艺|港台综艺|日韩综艺|欧美综艺|真人秀|tv)$/i.test(category.trim()))return "tv";
}
export function matchesCatalogIdentity(item:{title:string;year?:string;type_name?:string},identity:CatalogIdentity){
  const type=explicitMediaType(item.type_name);
  return sameMediaTitle(item.title,identity.title)&&normalizedMediaYear(item.year)===identity.year&&type===identity.type;
}

// A missing year/type never becomes a wildcard. Keep such records separate.
export function sourceWorkIdentity(item:{title:string;year?:string;type_name?:string}):CatalogIdentity|undefined{
  return validCatalogIdentity(item.title,explicitMediaType(item.type_name),item.year,undefined);
}
export function sameSourceWork(a:{title:string;year?:string;type_name?:string},b:{title:string;year?:string;type_name?:string}){
  const identity=sourceWorkIdentity(b);
  return !!identity&&matchesCatalogIdentity(a,identity);
}

// Only the same provider subject and matching title may supply a missing release year.
export function recoverCatalogIdentity(title:unknown,type:unknown,id:unknown,detail:{id?:unknown;title?:unknown;year?:unknown}|undefined){
  if(typeof id!=="string"||!/^\d{4,15}$/.test(id)||!detail||detail.id!==id||!sameMediaTitle(detail.title,title))return;
  return validCatalogIdentity(title,type,detail.year,id);
}

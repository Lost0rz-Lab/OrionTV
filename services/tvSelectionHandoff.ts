import {api,SearchResult} from "./api";
import {exactPlaybackIdentity} from "@/utils/tvSourcePolicy";

type Kind="search"|"play";
type Entry={kind:Kind;scope:string;expires:number;selected:SearchResult;items:SearchResult[]};
const entries=new Map<string,Entry>();
let sequence=0;
const clone=(x:SearchResult):SearchResult=>({...x,episodes:[...x.episodes],directEpisodes:x.directEpisodes?[...x.directEpisodes]:undefined});
function prune(){for(const [k,v] of entries)if(v.expires<=Date.now()||v.scope!==api.sessionScopeKey)entries.delete(k);}
// In-memory short-lived route handoff. Never serialize media URLs into route params.
export function createSelectionHandoff(kind:Kind,selected:SearchResult,items:SearchResult[]=[]):string{
 prune();const token=kind+"-"+(++sequence);
 entries.set(token,{kind,scope:api.sessionScopeKey,expires:Date.now()+45000,selected:clone(selected),items:items.slice(0,128).map(clone)});
 while(entries.size>12)entries.delete(entries.keys().next().value!);
 return token;
}
export function readSelectionHandoff(token:string|undefined,kind:Kind,source:string,id:string,title:string):{selected:SearchResult;items:SearchResult[]}|undefined{
 prune();const entry=token?entries.get(token):undefined;
 if(!entry||entry.kind!==kind||!exactPlaybackIdentity(entry.selected,source,id,title))return;
 return {selected:clone(entry.selected),items:entry.items.map(clone)};
}

// Preserve the current in-memory catalog on return from a detail route.
// An interrupted first request or pagination request can resume without clearing rows.
export function catalogOnFocus(current:{key:string;next:number;more:boolean;loading:boolean;error:boolean;items:readonly unknown[]},key:string){
 if(current.key!==key)return {reset:true,loadAt:0};
 if(current.error||!current.more)return {reset:false,loadAt:null};
 if(current.loading||current.items.length===0)return {reset:false,loadAt:current.next};
 return {reset:false,loadAt:null};
}
export function posterChoice<T>(tmdb:T|undefined,large:T|undefined,original:T|undefined,tmdbFailed:boolean,largeFailed:boolean):T|undefined {
 return (!tmdbFailed?tmdb:undefined)||(!largeFailed?large:undefined)||original;
}

// A URL alone is not evidence of a rendered backdrop.
export function heroMinHeight(height:number,landscape:boolean,detail=false){
 return Math.max(detail?360:440,Math.round(height*(landscape?(detail?0.64:0.70):(detail?0.48:0.52))));
}

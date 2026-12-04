export interface MediaCast {
 name:string;
 character?:string;
 portrait?:string;
}
export interface MediaArtwork {
 status:"matched"|"disabled"|"unresolved";
 tmdbId?:number;
 backdrop?:string;
 poster?:string;
 logo?:string;
 synopsis?:string;
 runtime?:number;
 cast?:MediaCast[];
}
const image=(value:unknown):string|undefined=>typeof value==="string"&&/^https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp)$/i.test(value)?value:undefined;
export function decodeMediaArtwork(data:any,type:"movie"|"tv",title:string,year:string):MediaArtwork{
 if(!["matched","disabled","unresolved"].includes(data?.status))throw Error("INVALID_ARTWORK");
 if(data.status!=="matched")return {status:data.status};
 if(data.mediaType!==type||data.year!==year||data.title!==title.trim()||!Number.isSafeInteger(data.tmdbId)||data.tmdbId<=0)throw Error("ARTWORK_IDENTITY_MISMATCH");
 const cast:MediaCast[]=(Array.isArray(data.cast)?data.cast:[]).filter((x:any)=>typeof x?.name==="string"&&x.name.trim()).slice(0,12).map((x:any)=>({
   name:x.name.trim().slice(0,120),character:typeof x.character==="string"?x.character.slice(0,120):undefined,portrait:image(x.portrait)
 }));
 return {status:"matched",tmdbId:data.tmdbId,backdrop:image(data.backdrop),poster:image(data.poster),logo:image(data.logo),synopsis:typeof data.synopsis==="string"?data.synopsis.slice(0,2500):undefined,runtime:Number.isInteger(data.runtime)&&data.runtime>0?data.runtime:undefined,cast};
}

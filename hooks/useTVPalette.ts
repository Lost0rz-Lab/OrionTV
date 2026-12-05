import {useCallback,useRef,useState} from "react";
import {ArtworkPalette,neutralPalette} from "@/utils/tvArtworkPalette";
export function useTVPalette(identity:string){
 const live=useRef(identity);live.current=identity;
 const [state,setState]=useState<{identity:string;palette:ArtworkPalette}|null>(null);
 const onPalette=useCallback((palette:ArtworkPalette)=>{
   if(live.current!==identity)return;
   setState(previous=>previous?.identity===identity&&previous.palette.base===palette.base&&previous.palette.panel===palette.panel&&previous.palette.accent===palette.accent&&previous.palette.veil===palette.veil?previous:{identity,palette});
 },[identity]);
 return {palette:state?.identity===identity?state.palette:neutralPalette,onPalette};
}

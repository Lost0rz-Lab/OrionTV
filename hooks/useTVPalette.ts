import {useCallback,useState} from "react";
import {ArtworkPalette,neutralPalette} from "@/utils/tvArtworkPalette";
export function useTVPalette(identity:string){
 const [state,setState]=useState<{identity:string;palette:ArtworkPalette}|null>(null);
 const onPalette=useCallback((palette:ArtworkPalette)=>setState({identity,palette}),[identity]);
 return {palette:state?.identity===identity?state.palette:neutralPalette,onPalette};
}

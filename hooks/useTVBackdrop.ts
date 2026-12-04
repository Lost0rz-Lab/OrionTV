import {useCallback,useRef,useState} from "react";
export function useTVBackdrop(candidate?:string){
 const live=useRef(candidate);live.current=candidate;
 const [status,setStatus]=useState<{url:string;loaded:boolean}|null>(null);
 const backdrop=candidate&&!(status?.url===candidate&&!status.loaded)?candidate:undefined;
 const landscape=!!backdrop&&status?.url===backdrop&&status.loaded===true;
 const onLoad=useCallback(()=>{if(candidate&&live.current===candidate)setStatus(previous=>previous?.url===candidate?previous:{url:candidate,loaded:true});},[candidate]);
 const onError=useCallback(()=>{if(candidate&&live.current===candidate)setStatus(previous=>previous?.url===candidate&&!previous.loaded?previous:{url:candidate,loaded:false});},[candidate]);
 return {backdrop,landscape,onLoad,onError};
}

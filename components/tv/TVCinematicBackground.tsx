import React,{useEffect,useRef,useState} from "react";
import {Image,ImageSourcePropType,StyleSheet,View,NativeModules,Platform,findNodeHandle} from "react-native";
import {LinearGradient} from "expo-linear-gradient";

import {ArtworkPalette,neutralPalette,paletteFromPixels} from "@/utils/tvArtworkPalette";
type Art={backdrop?:string;poster?:ImageSourcePropType;onPosterError?:()=>void;onBackdropLoad?:()=>void;onBackdropError?:()=>void;palette?:ArtworkPalette;onPalette?:(palette:ArtworkPalette)=>void};
function PaletteImage({source,cover,onError,onReady,onPalette}:{source:ImageSourcePropType;cover:boolean;onError?:()=>void;onReady?:()=>void;onPalette?:Art["onPalette"]}){
 const ref=useRef<React.ElementRef<typeof Image>>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(timer.current!==null)clearTimeout(timer.current);};},[]);
 const sampled=useRef(false);
 const loaded=()=>{onReady?.();if(sampled.current||!onPalette||!Platform.isTV||!NativeModules.OrionArtworkPalette?.sampleImage)return;
  if(timer.current!==null)clearTimeout(timer.current);
  timer.current=setTimeout(()=>{const tag=findNodeHandle(ref.current);if(!tag||!alive.current)return;
   sampled.current=true;
   void Promise.resolve(NativeModules.OrionArtworkPalette.sampleImage(tag)).then(pixels=>{if(alive.current)onPalette(paletteFromPixels(pixels));}).catch(()=>{});
  },120);
 };
 return <Image ref={ref} source={source} resizeMode={cover?"cover":"contain"} style={cover?styles.fill:styles.poster} onLoad={loaded} onError={()=>{if(timer.current!==null)clearTimeout(timer.current);alive.current=false;onError?.();}}/>;
}
function useArt(backdrop?:string,poster?:ImageSourcePropType){
 const [failed,setFailed]=useState("");
 const live=useRef(backdrop);live.current=backdrop;
 const art=backdrop&&failed!==backdrop?backdrop:undefined;
 return {art,source:art?{uri:art}:poster,fail:()=>{if(art&&live.current===art)setFailed(art);}};
}
// Image-derived ambient light across the page; no fixed palette or stretched foreground poster.
export function TVPageAmbient({backdrop,poster,onPosterError,palette=neutralPalette}:Art){
 const {art,source,fail}=useArt(backdrop,poster);
 return <View pointerEvents="none" style={[StyleSheet.absoluteFillObject,{backgroundColor:palette.base}]}>
  {source&&<Image source={source} resizeMode="cover" blurRadius={48} style={[styles.fill,{opacity:.52}]} onError={art?fail:onPosterError}/>}
  <View style={[StyleSheet.absoluteFillObject,{backgroundColor:"rgba(9,12,19,.23)"}]}/>
 </View>;
}
export default function TVCinematicBackground({backdrop,poster,onPosterError,onBackdropLoad,onBackdropError,palette=neutralPalette,onPalette}:Art){
 const {art,source,fail}=useArt(backdrop,poster);
 const failBackdrop=()=>{fail();onBackdropError?.();};
 return <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
  {source&&<Image source={source} resizeMode="cover" blurRadius={36} style={[styles.fill,{opacity:.64}]} onError={art?undefined:onPosterError}/>}
  {source&&<PaletteImage key={art||Image.resolveAssetSource(source)?.uri||"poster"} source={source} cover={!!art} onReady={art?onBackdropLoad:undefined} onError={art?failBackdrop:onPosterError} onPalette={onPalette}/> }
  <LinearGradient colors={[palette.veil,"rgba(9,12,19,.52)","rgba(9,12,19,.06)","rgba(9,12,19,0)"]} locations={[0,.34,.73,1]} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFillObject}/>
  <LinearGradient colors={["rgba(9,12,19,0)","rgba(9,12,19,0)","rgba(9,12,19,.35)"]} locations={[0,.63,1]} style={StyleSheet.absoluteFillObject}/>
 </View>;
}
const styles=StyleSheet.create({fill:{...StyleSheet.absoluteFillObject,width:"100%",height:"100%"},poster:{position:"absolute",right:"5%",top:0,width:"48%",height:"100%"}});

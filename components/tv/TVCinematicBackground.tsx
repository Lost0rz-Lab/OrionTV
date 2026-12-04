import React,{useState} from "react";
import {Image,ImageSourcePropType,StyleSheet,View} from "react-native";
import {LinearGradient} from "expo-linear-gradient";

type Art={backdrop?:string;poster?:ImageSourcePropType;onPosterError?:()=>void};
function useArt(backdrop?:string,poster?:ImageSourcePropType){
 const [failed,setFailed]=useState("");
 const art=backdrop&&failed!==backdrop?backdrop:undefined;
 return {art,source:art?{uri:art}:poster,fail:()=>{if(art)setFailed(art);}};
}
// Image-derived ambient light across the page; no fixed palette or stretched foreground poster.
export function TVPageAmbient({backdrop,poster,onPosterError}:Art){
 const {art,source,fail}=useArt(backdrop,poster);
 return <View pointerEvents="none" style={[StyleSheet.absoluteFillObject,{backgroundColor:"#141821"}]}>
  {source&&<Image source={source} resizeMode="cover" blurRadius={48} style={[styles.fill,{opacity:.85}]} onError={art?fail:onPosterError}/>}
  <View style={[StyleSheet.absoluteFillObject,{backgroundColor:"rgba(9,12,19,.40)"}]}/>
 </View>;
}
export default function TVCinematicBackground({backdrop,poster,onPosterError}:Art){
 const {art,source,fail}=useArt(backdrop,poster);
 return <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
  {source&&<Image source={source} resizeMode="cover" blurRadius={36} style={[styles.fill,{opacity:.64}]} onError={art?fail:onPosterError}/>}
  {art?<Image source={{uri:art}} resizeMode="cover" style={styles.fill} onError={fail}/>:poster?<Image source={poster} resizeMode="contain" style={styles.poster} onError={onPosterError}/>:null}
  <LinearGradient colors={["rgba(9,12,19,.76)","rgba(9,12,19,.52)","rgba(9,12,19,.06)","rgba(9,12,19,0)"]} locations={[0,.34,.73,1]} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFillObject}/>
  <LinearGradient colors={["rgba(9,12,19,0)","rgba(9,12,19,0)","rgba(9,12,19,.35)"]} locations={[0,.63,1]} style={StyleSheet.absoluteFillObject}/>
 </View>;
}
const styles=StyleSheet.create({fill:{...StyleSheet.absoluteFillObject,width:"100%",height:"100%"},poster:{position:"absolute",right:"5%",top:0,width:"48%",height:"100%"}});

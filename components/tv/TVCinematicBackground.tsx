import React,{useState} from "react";
import {Image,ImageSourcePropType,StyleSheet,View} from "react-native";
import {LinearGradient} from "expo-linear-gradient";

export default function TVCinematicBackground({backdrop,poster,onPosterError}:{backdrop?:string;poster?:ImageSourcePropType;onPosterError?:()=>void}){
  const [failed,setFailed]=useState("");
  const art=backdrop&&failed!==backdrop?backdrop:undefined;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFillObject,{backgroundColor:"#101014"}]}>
    {art?<Image source={{uri:art}} resizeMode="cover" style={styles.fill} onError={()=>setFailed(art)}/>:poster?<><Image source={poster} resizeMode="cover" blurRadius={24} style={[styles.fill,{opacity:.35}]} onError={onPosterError}/><Image source={poster} resizeMode="contain" style={styles.poster} onError={onPosterError}/></>:null}
    <LinearGradient colors={["#101014","rgba(16,16,20,.83)","rgba(16,16,20,.14)","rgba(16,16,20,0)"]} locations={[0,.34,.73,1]} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFillObject}/>
    <LinearGradient colors={["rgba(16,16,20,0)","rgba(16,16,20,0)","#101014"]} locations={[0,.63,1]} style={StyleSheet.absoluteFillObject}/>
  </View>;
}
const styles=StyleSheet.create({fill:{...StyleSheet.absoluteFillObject,width:"100%",height:"100%"},poster:{position:"absolute",right:0,top:0,width:"66%",height:"100%"}});

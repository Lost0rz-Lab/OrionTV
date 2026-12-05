import React from "react";
import {StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useRouter} from "expo-router";
import useAuthStore from "@/stores/authStore";
import {TVChannel} from "@/utils/tvChannels";
import {StyledButton} from "@/components/StyledButton";
import {TVFocusRow,TVFocusCell} from "./TVFocusScope";

export type TVNavPage="home"|TVChannel|"favorites"|"search"|"settings";
export function useTVNav(current:TVNavPage,signedIn:boolean){
 const router=useRouter(),logout=useAuthStore(s=>s.logout);
 const left=[
  {label:"首页",selected:current==="home",action:()=>router.navigate("/")},
  {label:"电影",selected:current==="movie",action:()=>router.navigate("/movies")},
  {label:"电视剧",selected:current==="tv",action:()=>router.navigate({pathname:"/tv-shows",params:{tag:"热门"}})},
  {label:"动漫",selected:current==="anime",action:()=>router.navigate({pathname:"/tv-shows",params:{tag:"日本动画"}})},
  {label:"纪录片",selected:current==="documentary",action:()=>router.navigate({pathname:"/tv-shows",params:{tag:"纪录片"}})},
  {label:"收藏",selected:current==="favorites",action:()=>router.navigate("/favorites")}
 ];
 const right=[
  {label:"搜索",selected:current==="search",action:()=>router.navigate("/search")},
  {label:"设置",selected:current==="settings",action:()=>router.navigate("/settings")},
  ...(signedIn?[{label:"退出登录",selected:false,action:()=>void logout()}]:[])
 ];
 return {left,right,count:left.length+right.length};
}
export default function TVTopNav({nav,signedIn,standalone=false}:{nav:ReturnType<typeof useTVNav>;signedIn:boolean;standalone?:boolean}){
 const {width}=useWindowDimensions(),compact=width<1500;
 const render=(n:typeof nav.left[number],i:number)=>{
  const btn=<StyledButton text={n.label} onPress={n.selected?()=>{}:n.action} isSelected={n.selected} hasTVPreferredFocus={!standalone&&i===0&&!signedIn} textStyle={[s.text,compact&&{fontSize:16}]} style={[s.button,compact&&{minWidth:0,paddingHorizontal:0}]}/>;
  return standalone?<View key={n.label}>{btn}</View>:<TVFocusCell key={n.label} row="nav" index={i}>{btn}</TVFocusCell>;
 };
 const row=<><Text style={[s.brand,compact&&{fontSize:24}]}>OrionTV</Text><View style={s.group}>{nav.left.map(render)}</View><View style={{flex:1}}/><View style={s.group}>{nav.right.map((n,i)=>render(n,nav.left.length+i))}</View></>;
 return standalone?<View style={[s.nav,compact&&{paddingHorizontal:24,gap:8}]}>{row}</View>:<TVFocusRow style={[s.nav,compact&&{paddingHorizontal:24,gap:8}]}>{row}</TVFocusRow>;
}
const s=StyleSheet.create({nav:{flexDirection:"row",alignItems:"center",paddingHorizontal:36,paddingVertical:10,gap:12},brand:{fontSize:30,fontWeight:"800",color:"#fff"},group:{flexDirection:"row",alignItems:"center",gap:6},button:{minWidth:62,paddingHorizontal:12},text:{fontSize:18,fontWeight:"600"}});

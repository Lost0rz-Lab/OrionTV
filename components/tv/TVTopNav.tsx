import React from "react";
import {StyleSheet,Text,View} from "react-native";
import {useRouter} from "expo-router";
import useAuthStore from "@/stores/authStore";
import {useSettingsStore} from "@/stores/settingsStore";
import {StyledButton} from "@/components/StyledButton";
import {TVFocusRow,TVFocusCell} from "./TVFocusScope";

export type TVNavPage="home"|"movie"|"tv"|"anime"|"favorites";
export function useTVNav(current:TVNavPage,signedIn:boolean){
 const router=useRouter(),logout=useAuthStore(s=>s.logout);
 const anime=useSettingsStore(s=>s.serverConfig?.Categories?.tv?.includes("日本动画")===true);
 const left=[
  {label:"首页",selected:current==="home",action:()=>router.navigate("/")},
  {label:"电影",selected:current==="movie",action:()=>router.navigate("/movies")},
  {label:"电视剧",selected:current==="tv",action:()=>router.navigate({pathname:"/tv-shows",params:{tag:"热门"}})},
  ...(anime?[{label:"动画",selected:current==="anime",action:()=>router.navigate({pathname:"/tv-shows",params:{tag:"日本动画"}})}]:[]),
  {label:"收藏",selected:current==="favorites",action:()=>router.navigate("/favorites")}
 ];
 const right=[
  {label:"搜索",selected:false,action:()=>router.navigate("/search")},
  {label:"设置",selected:false,action:()=>router.navigate("/settings")},
  ...(signedIn?[{label:"退出登录",selected:false,action:()=>void logout()}]:[])
 ];
 return {left,right,count:left.length+right.length};
}
export default function TVTopNav({nav,signedIn}:{nav:ReturnType<typeof useTVNav>;signedIn:boolean}){
 const render=(n:typeof nav.left[number],i:number)=><TVFocusCell key={n.label} row="nav" index={i}><StyledButton text={n.label} onPress={n.selected?()=>{}:n.action} isSelected={n.selected} hasTVPreferredFocus={i===0&&!signedIn} textStyle={s.text} style={s.button}/></TVFocusCell>;
 return <TVFocusRow style={s.nav}><Text style={s.brand}>OrionTV</Text><View style={s.group}>{nav.left.map(render)}</View><View style={{flex:1}}/><View style={s.group}>{nav.right.map((n,i)=>render(n,nav.left.length+i))}</View></TVFocusRow>;
}
const s=StyleSheet.create({nav:{flexDirection:"row",alignItems:"center",paddingHorizontal:48,paddingVertical:12,gap:18},brand:{fontSize:30,fontWeight:"800",color:"#fff"},group:{flexDirection:"row",alignItems:"center",gap:8},button:{minWidth:68},text:{fontSize:18,fontWeight:"600"}});

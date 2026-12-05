import React,{useCallback,useEffect,useState} from "react";
import {ActivityIndicator,FlatList,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useIsFocused} from "@react-navigation/native";
import useAuthStore from "@/stores/authStore";
import {useSettingsStore} from "@/stores/settingsStore";
import {storageConfig} from "@/services/storageConfig";
import {Favorite,FavoriteManager} from "@/services/storage";
import {api} from "@/services/api";
import VideoCard from "@/components/VideoCard.tv";
import {StyledButton} from "@/components/StyledButton";
import TVTopNav,{useTVNav} from "./TVTopNav";
import {TVFocusScope,TVFocusRow,TVFocusCell} from "./TVFocusScope";
type Item=Favorite&{key:string;source:string;id:string};
export default function TVFavoritesScreen(){
 const signedIn=useAuthStore(s=>s.isLoggedIn),base=useSettingsStore(s=>s.apiBaseUrl),focused=useIsFocused(),{width}=useWindowDimensions();
 const scope=JSON.stringify([base,storageConfig.scope,signedIn]);
 const nav=useTVNav("favorites",signedIn);
 const [state,setState]=useState<{scope:string;items:Item[];loading:boolean;error:boolean}>({scope:"",items:[],loading:true,error:false});
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!focused||!signedIn)return;
  let live=true;setState({scope,items:[],loading:true,error:false});
  void FavoriteManager.getAll().then(data=>{
   if(!live)return;
   const items=Object.entries(data).flatMap(([key,value])=>{
    const separator=key.indexOf("+");if(separator<1||separator===key.length-1)return [];
    return [{...value,key,source:key.slice(0,separator),id:key.slice(separator+1)}];
   });
   setState({scope,items,loading:false,error:false});
  }).catch(()=>{if(live)setState({scope,items:[],loading:false,error:true});});
  return()=>{live=false;};
 },[scope,focused,signedIn,retry]);
 const current=state.scope===scope?state:{items:[],loading:true,error:false};
 const cols=Math.max(2,Math.floor((width-96)/196));
 const rows=Array.from({length:Math.ceil(current.items.length/cols)},(_,i)=>current.items.slice(i*cols,(i+1)*cols));
 const focusRows=[{key:"nav",count:nav.count},...rows.map((row,i)=>({key:"favorites"+i,count:row.length})),{key:"retry",count:signedIn&&current.error?1:0}];
 return <View style={s.screen}><TVFocusScope rows={focusRows}><TVTopNav nav={nav} signedIn={signedIn}/><Text style={s.title}>我的收藏</Text>
 {!signedIn?<Text style={s.message}>请先登录</Text>:current.loading?<ActivityIndicator color="#fff"/>:current.error?<TVFocusRow style={s.row}><TVFocusCell row="retry" index={0}><StyledButton text="加载失败 · 重试" onPress={()=>setRetry(n=>n+1)}/></TVFocusCell></TVFocusRow>:<FlatList data={rows} keyExtractor={(_,i)=>String(i)} contentContainerStyle={s.grid} removeClippedSubviews={false} showsVerticalScrollIndicator={false} initialNumToRender={4} windowSize={7}
 ListEmptyComponent={<Text style={s.message}>暂无收藏</Text>}
 renderItem={({item:row,index:r})=><TVFocusRow style={s.row}>{row.map((item,i)=><TVFocusCell key={item.key} row={"favorites"+r} index={i}><VideoCard api={api} id={item.id} source={item.source} title={item.title} poster={item.cover} year={item.year} sourceName={item.source_name} mediaType={item.mediaType||(item.total_episodes>1?"tv":undefined)} doubanId={item.doubanId||(item.source==="douban"&&/^\d{4,15}$/.test(item.id)?item.id:undefined)}/></TVFocusCell>)}</TVFocusRow>}/>}
 </TVFocusScope></View>;
}
const s=StyleSheet.create({screen:{flex:1,backgroundColor:"#101014",paddingTop:28},title:{fontSize:42,fontWeight:"700",color:"#fff",marginHorizontal:48,marginTop:20},grid:{paddingHorizontal:40,paddingBottom:48},row:{flexDirection:"row",width:"100%"},message:{color:"#aaa",fontSize:18,padding:24}});

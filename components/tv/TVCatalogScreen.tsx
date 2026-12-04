import React,{useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,FlatList,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {api,DoubanItem} from "@/services/api";
import {catalogContinuation} from "@/utils/tvCatalogPolicy";
import {storageConfig} from "@/services/storageConfig";
import useAuthStore from "@/stores/authStore";
import {useSettingsStore} from "@/stores/settingsStore";
import {StyledButton} from "@/components/StyledButton";
import VideoCard from "@/components/VideoCard.tv";
import {TVFocusCell,TVFocusRow,TVFocusScope} from "./TVFocusScope";

const PAGE=24;
type CatalogState={key:string;items:DoubanItem[];next:number;more:boolean;limited?:boolean;loading:boolean;error:boolean};
const initial=(key:string):CatalogState=>({key,items:[],next:0,more:true,loading:false,error:false});
export default function TVCatalogScreen({type}:{type:"movie"|"tv"}){
  const router=useRouter(),params=useLocalSearchParams<{tag?:string}>(),{width}=useWindowDimensions();
  const signedIn=useAuthStore(s=>s.isLoggedIn),base=useSettingsStore(s=>s.apiBaseUrl);
  const categories=useSettingsStore(s=>s.serverConfig?.Categories?.[type]);
  const tags=categories?.length?categories:["热门"];
  const [selected,setSelected]=useState(typeof params.tag==="string"?params.tag:"热门");
  const tag=tags.includes(selected)?selected:tags[0];
  const key=JSON.stringify([base,storageConfig.scope,signedIn,type,tag]);
  const [state,setState]=useState<CatalogState>(()=>initial(key));
  const live=useRef(key),busy=useRef<string|null>(null),generation=useRef(0),request=useRef<AbortController|null>(null);
  live.current=key;
  const list=useRef<FlatList<DoubanItem[]>>(null);
  const current=state.key===key?state:initial(key);
  const load=useCallback(async(next:number,gen:number)=>{
    if(!signedIn||live.current!==key||generation.current!==gen||busy.current===key)return;
    busy.current=key;
    const controller=new AbortController();request.current=controller;
    setState(prev=>({... (prev.key===key?prev:initial(key)),loading:true,error:false}));
    try{
      const result=await api.getDoubanData(type,tag,PAGE,next,controller.signal);
      if(controller.signal.aborted||live.current!==key||generation.current!==gen)return;
      if(!Array.isArray(result.list))throw Error("INVALID_CATALOG");
      const cursor=result.nextStart??next+result.list.length;
      if(!Number.isSafeInteger(cursor)||cursor<next)throw Error("INVALID_CATALOG_CURSOR");
      setState(prev=>{
        if(prev.key!==key)return prev;
        const items=Array.from(new Map([...(next===0?[]:prev.items),...result.list].map(item=>[item.id||JSON.stringify([item.title,item.year]),item])).values());
        const continuation=catalogContinuation(next,cursor,result.list.length,result.hasMore??result.list.length===PAGE,api.isLibreTV);
        return {key,items,next:cursor,...continuation,loading:false,error:false};
      });
    }catch{if(!controller.signal.aborted&&live.current===key&&generation.current===gen)setState(prev=>prev.key===key?{...prev,loading:false,error:true}:prev);}
    finally{if(generation.current===gen&&busy.current===key)busy.current=null;}
  },[key,signedIn,type,tag]);
  useEffect(()=>{
    const gen=++generation.current;busy.current=null;setState(initial(key));
    list.current?.scrollToOffset({offset:0,animated:false});void load(0,gen);
    return ()=>{if(generation.current===gen){generation.current++;request.current?.abort();request.current=null;busy.current=null;}};
  },[key,load]);
  const columns=Math.max(2,Math.floor((width-96)/196));
  const rows=Array.from({length:Math.ceil(current.items.length/columns)},(_,i)=>current.items.slice(i*columns,(i+1)*columns));
  const focusRows=[{key:"nav",count:3},{key:"tags",count:tags.length},...rows.map((r,i)=>({key:"grid"+i,count:r.length})),{key:"more",count:!current.loading&&(current.more||current.error)?1:0}];
  const next=()=>{if(current.more&&!current.loading&&!current.error)void load(current.next,generation.current);};
  return <View style={styles.screen}><TVFocusScope rows={focusRows}>
    <TVFocusRow style={styles.nav}>
      <Text style={styles.brand}>OrionTV</Text>
      {[{label:"首页",action:()=>router.navigate("/")},{label:"电影",action:()=>{if(type!=="movie")router.replace("/movies");}},{label:"电视剧",action:()=>{if(type!=="tv")router.replace("/tv-shows");}}].map((n,i)=><TVFocusCell key={n.label} row="nav" index={i}><StyledButton text={n.label} onPress={n.action} isSelected={i===(type==="movie"?1:2)} style={styles.pill}/></TVFocusCell>)}
    </TVFocusRow>
    <Text style={styles.title}>{type==="movie"?"电影":"电视剧"}</Text>
    <FlatList horizontal data={tags} keyExtractor={t=>t} showsHorizontalScrollIndicator={false} style={{flexGrow:0}} contentContainerStyle={styles.tags} renderItem={({item,index})=><TVFocusCell row="tags" index={index}><StyledButton text={item} onPress={()=>setSelected(item)} isSelected={item===tag} style={styles.pill}/></TVFocusCell>}/>
    {!signedIn?<Text style={styles.message}>请先登录</Text>:<FlatList ref={list} data={rows} keyExtractor={(_,i)=>String(i)} showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.grid} removeClippedSubviews={false} initialNumToRender={4} windowSize={7} onEndReached={next} onEndReachedThreshold={.6}
      renderItem={({item:row,index:r})=><TVFocusRow style={styles.row}>{row.map((item,i)=><TVFocusCell key={item.id||JSON.stringify([item.title,item.year])} row={"grid"+r} index={i}><VideoCard api={api} source="douban" id={item.id||item.title} title={item.title} poster={item.poster} year={item.year} rate={item.rate} mediaType={type} doubanId={item.id}/></TVFocusCell>)}</TVFocusRow>}
      ListEmptyComponent={!current.loading&&!current.error?<Text style={styles.message}>暂无影视</Text>:null}
      ListFooterComponent={<View style={styles.footer}>{current.loading?<ActivityIndicator color="#fff"/>:current.error||current.more?<TVFocusCell row="more" index={0}><StyledButton text={current.error?"加载失败 · 重试":"加载更多"} onPress={()=>void load(current.next,generation.current)}/></TVFocusCell>:<Text style={styles.message}>{current.limited?"已到当前服务的推荐分页上限，可通过搜索查找其他影视":"已显示全部可用结果"}</Text>}</View>}/>}
  </TVFocusScope></View>;
}
const styles=StyleSheet.create({
 screen:{flex:1,backgroundColor:"#101014",paddingTop:28},nav:{flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:48},brand:{fontSize:32,fontWeight:"800",color:"#fff",marginRight:24},pill:{borderRadius:28,minWidth:88},title:{fontSize:42,fontWeight:"700",color:"#fff",marginHorizontal:48,marginTop:20},tags:{gap:10,paddingHorizontal:48,paddingVertical:12},grid:{paddingHorizontal:40,paddingBottom:48},row:{flexDirection:"row",width:"100%"},footer:{alignItems:"center",padding:24},message:{color:"#aaa",fontSize:18,padding:24}
});

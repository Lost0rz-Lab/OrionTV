import React,{useEffect,useRef,useState} from "react";
import {ActivityIndicator,Image,ScrollView,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useIsFocused} from "@react-navigation/native";
import {api,DoubanDetail} from "@/services/api";
import {useSettingsStore} from "@/stores/settingsStore";
import {storageConfig} from "@/services/storageConfig";
import {useTVArtwork} from "@/hooks/useTVArtwork";
import {useDirectSamples,rankDirect} from "@/hooks/useDirectSamples";
import {directBenchmarkAvailable,directEpisode,sampleLabel,sourceSampleKey} from "@/services/directBenchmark";
import type {SearchResultWithResolution} from "@/stores/detailStore";
import {CatalogIdentity,explicitMediaType,matchesCatalogIdentity} from "@/utils/tvMediaIdentity";
import {TVFocusScope,TVFocusRow,TVFocusCell} from "./TVFocusScope";
import TVCinematicBackground from "./TVCinematicBackground";
import TVCinematicButton from "./TVCinematicButton";

type Props={detail:SearchResultWithResolution;results:SearchResultWithResolution[];identity?:CatalogIdentity;loadingMore:boolean;partial:boolean;favorite:boolean;onSelect:(item:SearchResultWithResolution)=>void;onPlay:(index:number)=>void;onFavorite:()=>void;onRetry:()=>void;onBack:()=>void};
const chunk=<T,>(items:T[],n:number)=>Array.from({length:Math.ceil(items.length/n)},(_,i)=>items.slice(i*n,(i+1)*n));
const idOf=(x:SearchResultWithResolution)=>x.source+":"+x.id;
export default function TVCinematicDetail({detail,results,identity,loadingMore,partial,favorite,onSelect,onPlay,onFavorite,onRetry,onBack}:Props){
 const {width,height}=useWindowDimensions(),focused=useIsFocused();
 const base=useSettingsStore(s=>s.apiBaseUrl),scope=storageConfig.scope;
 const doubanEnabled=useSettingsStore(s=>s.serverConfig?.Capabilities?.doubanDetail===true);
 const valid=identity&&matchesCatalogIdentity(detail,identity)?identity:undefined;
 const type=valid?.type||explicitMediaType(detail.type_name);
 const title=valid?.title||detail.title,year=valid?.year||detail.year||"";
 // Freeze the fallback artwork and description for the current work, not the selected source.
 const workKey=JSON.stringify([base,scope,title,year,type||""]);
 const fallback=useRef({key:workKey,poster:detail.poster,desc:detail.desc});
 if(fallback.current.key!==workKey)fallback.current={key:workKey,poster:detail.poster,desc:detail.desc};
 const artwork=useTVArtwork({type:type||"movie",title,year,active:focused&&!!type});
 const [metadata,setMetadata]=useState<{key:string;data:DoubanDetail}|null>(null);
 const metaKey=JSON.stringify([workKey,valid?.doubanId]);
 useEffect(()=>{
   if(!focused||!doubanEnabled||!valid?.doubanId)return;
   const c=new AbortController();let active=true;
   void api.getDoubanDetail(valid.doubanId,valid.type,"auto",c.signal).then(data=>{
     if(active&&(!data.year||data.year===year)&&data.title===title)setMetadata({key:metaKey,data});
   }).catch(()=>{});
   return ()=>{active=false;c.abort();};
 },[focused,doubanEnabled,metaKey]);
 const meta=metadata?.key===metaKey?metadata.data:undefined;
 const [failedLogo,setFailedLogo]=useState("");
 const logo=artwork?.logo&&failedLogo!==artwork.logo?artwork.logo:undefined;
 const [expanded,setExpanded]=useState(false);
 const [ranked,setRanked]=useState(false);
 const samples=useDirectSamples(results,0,focused&&api.isLibreTV);
 const ordered=ranked?rankDirect(results,samples,0):results;
 const sourceCols=Math.max(2,Math.min(5,Math.floor((width-96)/245)));
 const episodeCols=Math.max(3,Math.floor((width-96)/124));
 const sources=chunk(ordered,sourceCols),episodes=chunk(detail.episodes,episodeCols);
 const series=type==="tv"||detail.episodes.length>1;
 const actions=[{label:"‹ 返回",fn:onBack},{label:series?"▶ 播放第1集":"▶ 播放",fn:()=>onPlay(0),primary:true,disabled:!detail.episodes.length},{label:favorite?"♥ 已收藏":"♡ 收藏",fn:onFavorite},{label:expanded?"收起片源":"切换片源 · "+results.length,fn:()=>setExpanded(v=>!v)},...(partial&&!loadingMore?[{label:"补充片源",fn:onRetry}]:[])];
 const rows=[{key:"actions",count:actions.length},...(series?episodes.map((r,i)=>({key:"episode"+i,count:r.length})):[]),{key:"source-controls",count:expanded?2:1},...(expanded?sources.map((r,i)=>({key:"source"+i,count:r.length})):[])];
 const sample=(item:SearchResultWithResolution)=>!api.isLibreTV?"":!directEpisode(item,0)?"无 HTTPS 直连":!directBenchmarkAvailable()?"本机测速不可用":sampleLabel(samples[sourceSampleKey(item,0)]);
 return <View style={s.screen}><TVFocusScope rows={rows}>
  <ScrollView showsVerticalScrollIndicator={false} removeClippedSubviews={false} contentContainerStyle={{paddingBottom:64}}>
   <View style={[s.hero,{minHeight:Math.max(400,height*.7)}]}>
    <TVCinematicBackground backdrop={artwork?.backdrop} poster={fallback.current.poster?api.getImageSource(fallback.current.poster):undefined}/>
    <View style={s.heroInfo}>
      {logo?<Image source={{uri:logo}} resizeMode="contain" style={s.logo} onError={()=>setFailedLogo(logo)}/>:<Text style={s.title} numberOfLines={2}>{title}</Text>}
      <Text style={s.meta}>{[meta?.rating?"豆瓣 "+meta.rating:null,year,artwork?.runtime?artwork.runtime+" 分钟":null,...(meta?.genres||[detail.type_name]).filter(Boolean).slice(0,3),series?detail.episodes.length+" 集":null].filter(Boolean).join("  ·  ")}</Text>
      <Text style={s.plot} numberOfLines={4}>{meta?.synopsis||artwork?.synopsis||fallback.current.desc||"暂无剧情简介"}</Text>
      <TVFocusRow style={s.actions}>{actions.map((a,i)=><TVFocusCell key={i} row="actions" index={i}><TVCinematicButton label={a.label} onPress={a.fn} primary={a.primary} disabled={a.disabled} preferred={i===1}/></TVFocusCell>)}</TVFocusRow>
      <Text numberOfLines={1} style={s.secondary}>当前来源：{detail.source_name}{api.isLibreTV?" · "+sample(detail):""}</Text>
    </View>
   </View>
   <View style={s.body}>
    {series&&<><Text style={s.heading}>选集 · {detail.episodes.length}</Text>
      {episodes.map((row,r)=><TVFocusRow key={r} style={s.row}>{row.map((_,i)=><TVFocusCell key={i} row={"episode"+r} index={i}><TVCinematicButton style={{width:112}} label={"第 "+(r*episodeCols+i+1)+" 集"} onPress={()=>onPlay(r*episodeCols+i)}/></TVFocusCell>)}</TVFocusRow>)}
      {!detail.episodes.length&&<Text style={s.secondary}>当前来源暂无可播放剧集。</Text>}</>}
    {!!(meta?.directors?.length||meta?.actors?.length)&&<View style={s.people}><Text style={s.heading}>演职人员</Text>
      {!!meta.directors?.length&&<Text style={s.secondary}>导演：{meta.directors.join(" / ")}</Text>}
      {!!meta.actors?.length&&<Text style={s.secondary}>主演：{meta.actors.join(" / ")}</Text>}</View>}
    <View style={s.sectionHeader}><Text style={s.heading}>播放来源 · {results.length}</Text>{loadingMore&&<ActivityIndicator color="#ddd"/>}</View>
    {api.isLibreTV&&<Text style={s.secondary}>Apple TV 本机 · 首集直连测速</Text>}
    <TVFocusRow style={s.row}>
      <TVFocusCell row="source-controls" index={0}><TVCinematicButton label={expanded?"收起全部来源":"查看全部来源"} onPress={()=>setExpanded(v=>!v)}/></TVFocusCell>
      {expanded&&<TVFocusCell row="source-controls" index={1}><TVCinematicButton label={ranked?"恢复原始顺序":"按直连速度排序"} onPress={()=>setRanked(v=>!v)}/></TVFocusCell>}
    </TVFocusRow>
    {expanded&&sources.map((row,r)=><TVFocusRow key={r} style={s.row}>{row.map((item,i)=><TVFocusCell key={idOf(item)} row={"source"+r} index={i}><TVCinematicButton label={item.source_name} selected={idOf(detail)===idOf(item)} style={{width:232,alignItems:"flex-start",borderRadius:14}} onPress={()=>onSelect(item)}>
      <Text style={s.sourceTitle} numberOfLines={1}>{idOf(detail)===idOf(item)?"✓ ":""}{item.source_name}</Text>
      <Text style={s.secondary}>{item.episodes.length} 集</Text><Text style={s.secondary} numberOfLines={2}>{sample(item)}</Text>
    </TVCinematicButton></TVFocusCell>)}</TVFocusRow>)}
   </View>
  </ScrollView>
 </TVFocusScope></View>;
}
const s=StyleSheet.create({screen:{flex:1,backgroundColor:"#101014"},hero:{justifyContent:"flex-end",paddingTop:54,paddingBottom:38,paddingHorizontal:48},heroInfo:{maxWidth:"75%",gap:14},logo:{width:"80%",height:120},title:{color:"#fff",fontSize:58,fontWeight:"800"},meta:{color:"#f0f0f0",fontSize:22,fontWeight:"600"},plot:{color:"#e4e4e4",fontSize:20,lineHeight:29,maxWidth:"86%"},actions:{flexDirection:"row",flexWrap:"wrap",gap:10},body:{paddingHorizontal:48},heading:{fontSize:28,fontWeight:"700",color:"#fff",marginBottom:12,marginTop:16},secondary:{fontSize:17,color:"#b9bac2",lineHeight:25},row:{flexDirection:"row",gap:10,marginVertical:7,width:"100%"},people:{marginVertical:10},sectionHeader:{flexDirection:"row",alignItems:"center",gap:12},sourceTitle:{fontSize:20,fontWeight:"600",color:"#fff",marginBottom:4}});

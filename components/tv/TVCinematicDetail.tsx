import React,{useEffect,useMemo,useRef,useState} from "react";
import {ActivityIndicator,Image,ScrollView,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useIsFocused} from "@react-navigation/native";
import {api} from "@/services/api";
import {useTVDoubanDetail} from "@/hooks/useTVDoubanDetail";
import {PlayRecordManager} from "@/services/storage";
import {resumeForSource} from "@/utils/tvResume";
import {chooseMeasuredSource} from "@/utils/tvSourcePolicy";
import {useSettingsStore} from "@/stores/settingsStore";
import {storageConfig} from "@/services/storageConfig";
import {useTVArtwork} from "@/hooks/useTVArtwork";
import {useDirectSamples,rankDirect} from "@/hooks/useDirectSamples";
import {createDirectBenchmarkSession,directBenchmarkAvailable,directEpisode,sampleLabel,sourceSampleKey} from "@/services/directBenchmark";
import type {SearchResultWithResolution} from "@/stores/detailStore";
import {CatalogIdentity,explicitMediaType,matchesCatalogIdentity} from "@/utils/tvMediaIdentity";
import {TVFocusScope,TVFocusRow,TVFocusCell} from "./TVFocusScope";
import TVCinematicBackground,{TVPageAmbient} from "./TVCinematicBackground";
import {useTVPalette} from "@/hooks/useTVPalette";
import {useTVBackdrop} from "@/hooks/useTVBackdrop";
import {heroMinHeight} from "@/utils/tvPresentationPolicy";
import TVCinematicButton from "./TVCinematicButton";

type Props={detail:SearchResultWithResolution|null;results:SearchResultWithResolution[];identity?:CatalogIdentity;catalogRoute?:boolean;catalogPoster?:string;associationLabel?:string;searchLabel?:string;initialSourcePinned?:boolean;discoveryError:string|null;loadingMore:boolean;partial:boolean;favorite:boolean;onSelect:(item:SearchResultWithResolution)=>void;onPlay:(index:number,position?:number,source?:SearchResultWithResolution,explicit?:boolean)=>void;onFavorite:()=>void;onRetry:()=>void;onBack:()=>void;onSearch?:()=>void};
const chunk=<T,>(items:T[],n:number)=>Array.from({length:Math.ceil(items.length/n)},(_,i)=>items.slice(i*n,(i+1)*n));
const idOf=(x:SearchResultWithResolution)=>x.source+":"+x.id;
export default function TVCinematicDetail({detail,results,identity,catalogRoute,catalogPoster,associationLabel,searchLabel,initialSourcePinned,discoveryError,loadingMore,partial,favorite,onSelect,onPlay,onFavorite,onRetry,onBack,onSearch}:Props){
 const {width,height}=useWindowDimensions(),focused=useIsFocused();
 const base=useSettingsStore(s=>s.apiBaseUrl),scope=storageConfig.scope;
 const valid=identity&&(!detail||matchesCatalogIdentity(detail,identity))?identity:undefined;
 const type=valid?.type||explicitMediaType(detail?.type_name);
 const title=valid?.title||detail?.title||"",year=valid?.year||detail?.year||"";
 // Freeze the fallback artwork and description for the current work, not the selected source.
 const workKey=JSON.stringify([base,scope,title,year,type||""]);
 const poster=typeof catalogPoster==="string"&&/^https:\/\//i.test(catalogPoster)?catalogPoster:"";
 const fallback=useRef({key:workKey,poster:poster||detail?.poster,desc:detail?.desc});
 if(fallback.current.key!==workKey)fallback.current={key:workKey,poster:poster||detail?.poster,desc:detail?.desc};
 if(!fallback.current.poster&&detail?.poster)fallback.current.poster=detail.poster;
 if(!fallback.current.desc&&detail?.desc)fallback.current.desc=detail.desc;
 const artwork=useTVArtwork({type:type||"movie",title,year,active:focused&&!!type&&!associationLabel});
 const meta=useTVDoubanDetail(valid?.doubanId,valid?.type||"movie",title,year,focused)?.data;
 const [failedLogo,setFailedLogo]=useState("");
 const logo=artwork?.logo&&failedLogo!==artwork.logo?artwork.logo:undefined;
 const [expanded,setExpanded]=useState(false);
 const selectedKey=detail?idOf(detail):"";
 const resumeKey=JSON.stringify([workKey,selectedKey]);
 const [resumeState,setResumeState]=useState<{key:string;value:{index:number;position:number;percent:number}|null}|null>(null);
 useEffect(()=>{
   if(!focused||!detail)return;
   let active=true;
   void PlayRecordManager.get(detail.source,String(detail.id)).then(record=>{
     if(active)setResumeState({key:resumeKey,value:resumeForSource(record,detail)});
   }).catch(()=>{if(active)setResumeState({key:resumeKey,value:null});});
   return ()=>{active=false;};
 },[focused,resumeKey,detail?.episodes.length]);
 const resume=resumeState?.key===resumeKey?resumeState.value:null;
 const [refreshEpoch,setRefreshEpoch]=useState(0);
 const probeSession=useMemo(()=>createDirectBenchmarkSession(),[workKey,focused,refreshEpoch]);
 const [manual,setManual]=useState(Boolean(initialSourcePinned));
 const [confirmedSource,setConfirmedSource]=useState("");
 const catalogNeedsChoice=!!catalogRoute&&(loadingMore||partial);
 const explicitlySelected=!!selectedKey&&confirmedSource===selectedKey;
 const [episodeTarget,setEpisodeTarget]=useState<number|null>(null);
 const defaultIndex=resume?.index||0;
 const [probeIndex,setProbeIndex]=useState(defaultIndex);
 const targetIndex=episodeTarget!==null&&episodeTarget<(detail?.episodes.length||0)?episodeTarget:defaultIndex;
 useEffect(()=>{if(!focused)return;const t=setTimeout(()=>setProbeIndex(targetIndex),350);return()=>clearTimeout(t);},[targetIndex,focused]);
 useEffect(()=>{setEpisodeTarget(null);},[selectedKey]);
 const samples=useDirectSamples(results,probeIndex,focused&&api.isLibreTV&&!!detail,probeSession);
 const recommendation=useMemo(()=>api.isLibreTV?chooseMeasuredSource(detail||undefined,results,probeIndex,(item,i)=>samples[sourceSampleKey(item,i)]):undefined,[detail,results,probeIndex,samples]);
 const start=(index:number,position?:number)=>{
   if(!detail||catalogNeedsChoice&&!explicitlySelected)return;
   // Never silently cross-source a resume or series episode with unverified alignment.
   const canAuto=!loadingMore&&!partial&&!manual&&resumeState?.key===resumeKey&&!resume&&position===undefined&&type==="movie"&&detail.episodes.length===1&&probeIndex===index;
   onPlay(index,position??(resumeState?.key===resumeKey&&!resume?0:undefined),canAuto?recommendation||detail:detail,explicitlySelected);
 };
 const ordered=useMemo(()=>api.isLibreTV?rankDirect(results,samples,probeIndex):results,[results,samples,probeIndex]);
 const sourceCols=Math.max(2,Math.min(5,Math.floor((width-96)/245)));
 const episodeCols=Math.max(2,Math.min(10,Math.floor((width-96)/118)));
 const episodeWidth=Math.floor((width-96-(episodeCols-1)*10)/episodeCols);
 const sources=chunk(ordered,sourceCols),episodes=chunk(detail?.episodes||[],episodeCols);
 const series=type==="tv"||Boolean(detail&&detail.episodes.length>1);
 const playable=Boolean(detail?.episodes.length)&&(!catalogNeedsChoice||explicitlySelected);
 const actions:{label:string;fn:()=>void;primary?:boolean}[]=[{label:"‹ 返回",fn:onBack},
   ...(playable?[{label:resume?(series?"▶ 继续第"+(resume.index+1)+"集":"▶ 继续观看"):(series?"▶ 播放第1集":"▶ 播放"),fn:()=>start(defaultIndex,resume?.position),primary:true}]:[]),
   ...(catalogNeedsChoice&&detail&&!explicitlySelected?[{label:"选择当前影片片源",fn:()=>setExpanded(true)}]:[]),
   ...(detail?[{label:favorite?"♥ 已收藏":"♡ 收藏",fn:onFavorite}]:[]),
   ...(!loadingMore&&(partial||discoveryError)?[{label:"重新搜索片源",fn:onRetry}]:[]),
   ...(onSearch?[{label:searchLabel||"重新搜索关联",fn:onSearch}]:[])];
 const rows=[{key:"actions",count:actions.length},{key:"source-controls",count:results.length?(expanded&&api.isLibreTV?2:1):0},...(expanded?sources.map((r,i)=>({key:"source"+i,count:r.length})):[]),...(series&&playable?episodes.map((r,i)=>({key:"episode"+i,count:r.length})):[])];
 const sample=(item:SearchResultWithResolution)=>!api.isLibreTV?"":!directEpisode(item,probeIndex)?"无 HTTPS 直连":!directBenchmarkAvailable()?"本机测速不可用":sampleLabel(samples[sourceSampleKey(item,probeIndex)]);
 const [failedPoster,setFailedPoster]=useState("");
 const displayPoster=artwork?.poster&&artwork.poster!==failedPoster?{uri:artwork.poster}:fallback.current.poster?api.getImageSource(fallback.current.poster):undefined;
 const onPosterError=()=>{if(artwork?.poster&&displayPoster?.uri===artwork.poster)setFailedPoster(artwork.poster);};
 const backdrop=useTVBackdrop(artwork?.backdrop);
 const {palette,onPalette}=useTVPalette(JSON.stringify([workKey,backdrop.backdrop,displayPoster?.uri]));
 return <View style={s.screen}><TVPageAmbient palette={palette} backdrop={backdrop.landscape?backdrop.backdrop:undefined} poster={displayPoster} onPosterError={onPosterError}/><TVFocusScope rows={rows}>
  <ScrollView showsVerticalScrollIndicator={false} removeClippedSubviews={false} contentContainerStyle={{paddingBottom:64}}>
   <View style={[s.hero,{minHeight:heroMinHeight(height,backdrop.landscape,true)}]}>
    <TVCinematicBackground palette={palette} onPalette={focused?onPalette:undefined} backdrop={backdrop.backdrop} onBackdropLoad={backdrop.onLoad} onBackdropError={backdrop.onError} poster={displayPoster} onPosterError={onPosterError}/>
    <View style={s.heroInfo}>
      {logo?<Image source={{uri:logo}} resizeMode="contain" style={s.logo} onError={()=>setFailedLogo(logo)}/>:<Text style={s.title} numberOfLines={2}>{title}</Text>}
      <Text style={s.meta}>{[meta?.rating?"豆瓣 "+meta.rating:null,year,artwork?.runtime?artwork.runtime+" 分钟":null,...(meta?.genres||[detail?.type_name]).filter(Boolean).slice(0,3),series&&detail?detail.episodes.length+" 集":null].filter(Boolean).join("  ·  ")}</Text>
      <Text style={s.plot} numberOfLines={4}>{meta?.synopsis||artwork?.synopsis||fallback.current.desc||"暂无剧情简介"}</Text>
      <TVFocusRow style={s.actions}>{actions.map((a,i)=><TVFocusCell key={i} row="actions" index={i}><TVCinematicButton label={a.label} onPress={a.fn} primary={a.primary} preferred={i===(playable?1:0)}/></TVFocusCell>)}</TVFocusRow>
      {!!associationLabel&&<Text style={s.secondary}>{associationLabel}</Text>}
      {detail?<Text numberOfLines={1} style={s.secondary}>当前来源：{detail.source_name}{api.isLibreTV?" · "+sample(detail):""}</Text>:<View style={s.sectionHeader}>{loadingMore&&<ActivityIndicator color="#ddd"/>}<Text style={s.secondary}>{loadingMore?"正在搜索可播放片源…":discoveryError||"暂无可播放片源"}</Text></View>}
    </View>
   </View>
   <View style={s.body}>
    {expanded&&api.isLibreTV&&<><Text style={s.secondary}>Apple TV 本机 · 第 {probeIndex+1} 集直连测速 · 默认速度排序{manual?" · 已锁定手动来源":""}</Text>{recommendation&&<Text style={s.secondary}>推荐：{recommendation.source_name} · {sample(recommendation)}{manual||series?" · 供手动切换":""}</Text>}</>}
    {results.length>0&&<TVFocusRow style={s.row}>
      <TVFocusCell row="source-controls" index={0}><TVCinematicButton label={expanded?"收起片源 · "+results.length:"片源 · "+results.length+" · "+(detail?.source_name||"选择来源")} onPress={()=>setExpanded(v=>!v)}/></TVFocusCell>
      {expanded&&api.isLibreTV&&<TVFocusCell row="source-controls" index={1}><TVCinematicButton label="重新测速" disabled={!directBenchmarkAvailable()} onPress={()=>setRefreshEpoch(v=>v+1)}/></TVFocusCell>}
    </TVFocusRow>}
    {expanded&&sources.map((row,r)=><TVFocusRow key={r} style={s.row}>{row.map((item,i)=><TVFocusCell key={idOf(item)} row={"source"+r} index={i}><TVCinematicButton label={item.source_name} selected={selectedKey===idOf(item)} style={{width:232,backgroundColor:palette.panel,alignItems:"flex-start",borderRadius:14}} onPress={()=>{setManual(true);setConfirmedSource(idOf(item));onSelect(item);}}>
      <Text style={s.sourceTitle} numberOfLines={1}>{selectedKey===idOf(item)?"✓ ":""}{item.source_name}{recommendation&&idOf(recommendation)===idOf(item)?" · 推荐":""}</Text>
      <Text style={s.secondary}>{item.episodes.length} 集</Text><Text style={s.secondary} numberOfLines={2}>{sample(item)}</Text>
    </TVCinematicButton></TVFocusCell>)}</TVFocusRow>)}
    {series&&detail&&playable&&<><Text style={s.heading}>选集 · {detail.episodes.length}</Text>
      {episodes.map((row,r)=><TVFocusRow key={r} style={s.row}>{row.map((_,i)=>{const index=r*episodeCols+i,active=resume?.index===index;return <TVFocusCell key={i} row={"episode"+r} index={i}>
        <TVCinematicButton style={{width:episodeWidth,minWidth:0,backgroundColor:palette.panel,paddingHorizontal:0,paddingVertical:0,borderRadius:12,overflow:"hidden",alignItems:"stretch"}} label={"第 "+(index+1)+" 集"} selected={active} onFocus={()=>setEpisodeTarget(index)} onPress={()=>start(index,active?resume?.position:undefined)}>
          <View style={{height:58,alignItems:"center",justifyContent:"center"}}>
            <Text style={{color:"#fff",fontSize:24,fontWeight:"700"}}>{String(index+1).padStart(2,"0")}{active?" · ▶":""}</Text>
            {active&&<View style={s.episodeProgress}><View style={{height:4,width:Math.round(episodeWidth*resume!.percent/100),backgroundColor:palette.accent}}/></View>}
          </View>
        </TVCinematicButton>
      </TVFocusCell>})}</TVFocusRow>)}
      {!detail.episodes.length&&<Text style={s.secondary}>当前来源暂无可播放剧集。</Text>}</>}
    {!!(meta?.directors?.length||meta?.actors?.length||artwork?.cast?.length)&&<View style={s.people}>
      <Text style={s.heading}>演职人员</Text>
      {!!meta?.directors?.length&&<Text style={s.secondary}>导演：{meta.directors.join(" / ")}</Text>}
      {artwork?.cast?.some(person=>person.portrait)?<View style={{flexDirection:"row",flexWrap:"wrap",gap:14}}>
        {artwork.cast.map((person,i)=><View key={i} style={{width:112,alignItems:"center",gap:5}}>
          <View style={{width:104,height:138,borderRadius:10,backgroundColor:"#262a34",overflow:"hidden",justifyContent:"center",alignItems:"center"}}>
            <Text style={s.secondary}>演员</Text>
            {person.portrait&&<Image source={{uri:person.portrait}} resizeMode="cover" style={StyleSheet.absoluteFillObject}/>}
          </View>
          <Text style={{color:"#fff",fontSize:16}} numberOfLines={2}>{person.name}</Text>
          {!!person.character&&<Text style={{color:"#aaa",fontSize:14}} numberOfLines={2}>{person.character}</Text>}
        </View>)}
      </View>:<Text style={s.secondary}>主演：{(artwork?.cast?.length?artwork.cast.map(person=>person.name):meta?.actors||[]).join(" / ")}</Text>}
    </View>}
    {artwork&&<Text style={{color:"#a0a0a0",fontSize:14,marginVertical:12}}>影视图片及补充资料：TMDB</Text>}

   </View>
  </ScrollView>
 </TVFocusScope></View>;
}
const s=StyleSheet.create({screen:{flex:1,backgroundColor:"#101014"},hero:{justifyContent:"flex-end",paddingTop:54,paddingBottom:38,paddingHorizontal:48},heroInfo:{maxWidth:"62%",gap:14},logo:{width:"80%",height:120},title:{color:"#fff",fontSize:58,fontWeight:"800"},meta:{color:"#f0f0f0",fontSize:22,fontWeight:"600"},plot:{color:"#e4e4e4",fontSize:20,lineHeight:29,maxWidth:"86%"},actions:{flexDirection:"row",flexWrap:"wrap",gap:10},body:{paddingHorizontal:48},heading:{fontSize:28,fontWeight:"700",color:"#fff",marginBottom:12,marginTop:16},secondary:{fontSize:17,color:"#b9bac2",lineHeight:25},row:{flexDirection:"row",gap:10,marginVertical:7,width:"100%"},people:{marginVertical:10},sectionHeader:{flexDirection:"row",alignItems:"center",gap:12},episodeArt:{backgroundColor:"#222630",alignItems:"center",justifyContent:"center",overflow:"hidden"},episodeNumber:{fontSize:48,color:"#fff",fontWeight:"800"},episodeLabel:{color:"#fff",fontSize:17,padding:12},episodeProgress:{position:"absolute",bottom:0,left:0,right:0,height:4,backgroundColor:"#555"},sourceTitle:{fontSize:20,fontWeight:"600",color:"#fff",marginBottom:4}});

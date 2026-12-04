import React,{useEffect,useRef,useState} from "react";
import {ActivityIndicator,Image,Modal,NativeModules,ScrollView,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useRouter} from "expo-router";
import {TransientMetadataCache} from "@/utils/transientMetadataCache";

import {api,DoubanDetail} from "@/services/api";
import {useTVArtwork} from "@/hooks/useTVArtwork";
import TVCinematicBackground from "./TVCinematicBackground";
import {FavoriteManager} from "@/services/storage";
import {storageConfig} from "@/services/storageConfig";
import {useIsFocused} from "@react-navigation/native";
import {useSettingsStore} from "@/stores/settingsStore";
import {StyledButton} from "@/components/StyledButton";
import VideoCard from "@/components/VideoCard.tv";
import {TVFocusScope,TVFocusRow,TVFocusCell} from "./TVFocusScope";
import {useTVHomeCatalog} from "@/hooks/useTVHomeCatalog";

import type {RowItem} from "@/stores/homeStore";
import {useApiConfig,getApiConfigErrorMessage} from "@/hooks/useApiConfig";
import useAuthStore from "@/stores/authStore";

export default function TVHomeScreen(){
  const router=useRouter(),{width,height}=useWindowDimensions();
  const {definitions,rows,records,more,refreshShelf,refreshRecords,signedIn}=useTVHomeCatalog();
  const screenFocused=useIsFocused();
  const metadataSupported=useSettingsStore(s=>s.serverConfig?.Capabilities?.doubanDetail===true);
  const config=useApiConfig(),logout=useAuthStore(s=>s.logout);
  
  const [heroCategory,setHeroCategory]=useState("movie-hot");
  const [heroIndex,setHeroIndex]=useState(0);
  const [heroPaused,setHeroPaused]=useState(false);
  const [metadataOpen,setMetadataOpen]=useState(false);
  const [heroBatch,setHeroBatch]=useState(0);
  const [fixtureProbePassed,setFixtureProbePassed]=useState(false);
  useEffect(()=>{
    const fixture=NativeModules.OrionSessionCookies?.homeFixtureBase;
    if(!fixture||!signedIn||!NativeModules.OrionDirectProbe?.sample)return;
    let current=true;
    void NativeModules.OrionDirectProbe.sample(fixture.replace(/\/orion$/,"/direct-fixture/sample.ts"),false).then((sample:any)=>{
      if(current&&sample.bytes===196*1024&&sample.elapsedMs>0&&sample.responseMs>0)setFixtureProbePassed(true);
    }).catch(()=>{});
    return ()=>{current=false;};
  },[signedIn]);
  const [meta,setMeta]=useState<{key:string;data?:DoubanDetail;error?:boolean}|null>(null);
  const [favorited,setFavorited]=useState(false);
  const cache=useRef(new TransientMetadataCache<DoubanDetail>(100,6*60*60*1000));
  useEffect(()=>{cache.current.clear();setMeta(null);},[signedIn,api.baseURL]);
  const category=definitions.find(s=>s.key===heroCategory)||definitions[0];
  const pool=(category?rows[category.key]?.items||[]:[]).filter(item=>item.poster);
  const heroes=pool.slice(heroBatch*10,heroBatch*10+10);
  const hero=heroes[heroIndex%Math.max(1,heroes.length)];
  const heroKey=hero?storageConfig.scope+"|"+hero.mediaType+"|"+hero.id:"";
  const detail=meta?.key===heroKey?meta.data:undefined;
  const artwork=useTVArtwork({type:hero?.mediaType||"movie",title:hero?.title||"",year:detail?.year||hero?.year||"",active:signedIn&&screenFocused&&!!hero});
  const [failedLogo,setFailedLogo]=useState("");
  const logo=artwork?.logo&&failedLogo!==artwork.logo?artwork.logo:undefined;
  useEffect(()=>{
    if(!signedIn||!hero?.doubanId||!metadataSupported||!screenFocused)return;
    let current=true;
    const key=heroKey, cached=cache.current.get(key);
    if(cached){setMeta({key,data:cached});return;}
    setMeta({key});
    void api.getDoubanDetail(hero.doubanId,hero.mediaType||"movie","auto").then(data=>{
      if(!current)return;
      cache.current.set(key,data);
      setMeta({key,data});
    }).catch(()=>{if(current)setMeta({key,error:true});});
    return ()=>{current=false;};
  },[heroKey,signedIn,metadataSupported,screenFocused]);
  useEffect(()=>{
    let current=true;setFavorited(false);
    if(hero&&signedIn)void FavoriteManager.isFavorited("douban",hero.id).then(value=>{if(current)setFavorited(value);}).catch(()=>{});
    return ()=>{current=false;};
  },[heroKey,signedIn,screenFocused]);
  useEffect(()=>{
    if(!screenFocused||heroPaused||metadataOpen||heroes.length<2)return;
    const timer=setInterval(()=>setHeroIndex(i=>(i+1)%heroes.length),7500);
    return ()=>clearInterval(timer);
  },[screenFocused,heroPaused,metadataOpen,heroes.length,heroCategory]);
  const move=(delta:number)=>setHeroIndex(i=>(i+delta+heroes.length)%Math.max(1,heroes.length));
  const cycleCategory=()=>{
    if(!definitions.length)return;
    setHeroCategory(definitions[(definitions.findIndex(s=>s.key===category?.key)+1)%definitions.length].key);
    setHeroIndex(0);setHeroBatch(0);
  };
  const favoriteHero=async()=>{
    if(!hero||!signedIn)return;
    const key=heroKey;
    try {
      const result=await FavoriteManager.toggle("douban",hero.id,{title:hero.title,cover:hero.poster,source_name:"豆瓣",
        total_episodes:0,search_title:hero.title,year:detail?.year||hero.year||""});
      if(key===activeHero.current)setFavorited(result);
    }catch{/* retain the last confirmed favorite state */}
  };
  const activeHero=useRef(heroKey);activeHero.current=heroKey;
  const heroImage=hero?api.getImageSource(hero.poster.replace("/s_ratio_poster/public/","/m_ratio_poster/public/")):undefined;
  const [largeFailed,setLargeFailed]=useState("");
  const art=hero&&largeFailed===heroKey?api.getImageSource(hero.poster):heroImage;
  const shelves=[...definitions].sort((a,b)=>(a.key==="tv-hot"?-1:b.key==="tv-hot"?1:0));
  const showHero=!!hero;
  const showRecords=records.length>0;
  const nav=[{label:"首页",action:()=>{},selected:true},
    {label:"电影",action:()=>router.push("/movies"),selected:false},
    {label:"电视剧",action:()=>router.push("/tv-shows"),selected:false},
    {label:"搜索",action:()=>router.push("/search")},{label:"收藏",action:()=>router.push("/favorites")},
    {label:"设置",action:()=>router.push("/settings")},
    ...(signedIn?[{label:"退出登录",action:()=>void logout()}]:[])];
  const focusRows=[{key:"nav",count:nav.length},
    ...(showHero?[{key:"hero-top",count:2},{key:"hero-actions",count:3},{key:"hero",count:3}]:[]),
    ...(showRecords?[{key:"resume",count:records.length}]:[]),
    ...shelves.map(s=>({key:s.key,count:(rows[s.key]?.items.length||0)+
      (rows[s.key]&&(!rows[s.key].loading||rows[s.key].items.length>0)&&(rows[s.key].more||rows[s.key].error)?1:0)}))];
  const open=(item:RowItem)=>router.push({pathname:"/detail",params:{q:item.title,source:item.source,...(item.source!=="douban"?{id:item.id}:{doubanId:item.doubanId||"",mediaType:item.mediaType||"",year:item.year||"",catalogPoster:item.poster})}});
  const heroFocus={onFocus:()=>setHeroPaused(true),onBlur:()=>setHeroPaused(false)};
  const card=(item:RowItem,index:number,row:string)=>(
    <TVFocusCell key={item.source+":"+item.id} row={row} index={index}>
      <VideoCard api={api} id={item.id} source={item.source} title={item.title} poster={item.poster}
        rate={item.rate} year={item.year} mediaType={item.mediaType} doubanId={item.doubanId} progress={item.progress} playTime={item.play_time}
        episodeIndex={item.episodeIndex} totalEpisodes={item.totalEpisodes} sourceName={item.sourceName}
        onRecordDeleted={refreshRecords}/>
    </TVFocusCell>
  );
  const renderShelf=(key:string,title:string,items:RowItem[],extra?:React.ReactNode)=>(
    <View key={key} style={styles.shelf}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <TVFocusRow style={styles.shelfGuide}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} removeClippedSubviews={false}
          contentContainerStyle={styles.shelfContent}>
          {items.map((item,index)=>card(item,index,key))}
          {extra}
        </ScrollView>
      </TVFocusRow>
    </View>
  );
  return <View style={styles.screen}>
    {showHero&&art&&<View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      <Image source={art} resizeMode="cover" blurRadius={18} style={styles.pageAmbient} onError={()=>setLargeFailed(heroKey)}/>
      <View style={[StyleSheet.absoluteFillObject,{backgroundColor:"rgba(8,10,19,.74)"}]}/>
    </View>}
    <TVFocusScope rows={focusRows}>
      <TVFocusRow style={styles.nav}>
        <Text style={styles.brand}>OrionTV</Text>
        {nav.map((n,i)=><TVFocusCell key={n.label} row="nav" index={i}>
          <StyledButton text={n.label} onPress={n.action} isSelected={n.selected}
            hasTVPreferredFocus={i===0&&!signedIn} textStyle={styles.navText} style={styles.navButton}/>
        </TVFocusCell>)}
      </TVFocusRow>
      {!config.isConfigured||!config.isValid?(
        <View style={styles.center}><Text style={styles.message}>{getApiConfigErrorMessage(config)}</Text></View>
      ):!signedIn?(
        <View style={styles.center}><Text style={styles.message}>请先登录 LibreTV</Text></View>
      ):(
        <View style={styles.contentGuide}>
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false} removeClippedSubviews={false}
            contentContainerStyle={styles.contentPadding}>
            {showHero&&hero&&(
              <View style={[styles.hero,{height:Math.max(480,height*.76)}]}>
                <TVCinematicBackground backdrop={artwork?.backdrop} poster={art} onPosterError={()=>setLargeFailed(heroKey)}/>
                <TVFocusRow style={styles.heroTop}>
                  <TVFocusCell row="hero-top" index={0}><StyledButton {...heroFocus} text={(category?.title||"热门电影")+" ▾"} onPress={cycleCategory}/></TVFocusCell>
                  <TVFocusCell row="hero-top" index={1}><StyledButton {...heroFocus} text="换一批" onPress={()=>{if(category){if((heroBatch+1)*10<pool.length){setHeroBatch(b=>b+1);setHeroIndex(0);if(rows[category.key]?.more)more(category);}else if(rows[category.key]?.more){more(category);}else{setHeroBatch(0);setHeroIndex(0);refreshShelf(category);}}}}/></TVFocusCell>
                </TVFocusRow>
                <View style={styles.heroText}>
                  <Text style={styles.kicker}>豆瓣 · {category?.title||"精选推荐"}</Text>
                  {logo?<Image source={{uri:logo}} resizeMode="contain" style={{width:"95%",height:108,marginBottom:16}} onError={()=>setFailedLogo(logo)}/>:<Text numberOfLines={2} style={styles.heroTitle}>{detail?.title||hero.title}</Text>}
                  <Text numberOfLines={2} style={styles.heroMeta}>{[detail?.rating||hero.rate?"豆瓣 "+(detail?.rating||hero.rate)+" / 10":null,detail?.year||hero.year,
                    ...(detail?.genres||[]).slice(0,3),detail?.ratingCount?detail.ratingCount.toLocaleString()+" 人评价":null].filter(Boolean).join("  ·  ")||"热门推荐"}</Text>
                  {!!(detail?.directors?.length||detail?.actors?.length)&&<Text numberOfLines={2} style={styles.people}>{[
                    detail?.directors?.length?"导演："+detail.directors.slice(0,2).join(" / "):null,
                    detail?.actors?.length?"主演："+detail.actors.slice(0,5).join(" / "):null].filter(Boolean).join("   ")}</Text>}
                  <Text numberOfLines={4} style={styles.description}>{detail?.synopsis||artwork?.synopsis||(!metadataSupported||!hero.doubanId?"暂无豆瓣详情":meta?.key===heroKey&&meta.error?"豆瓣详情暂不可用，可直接搜索播放":"正在读取剧情简介…")}</Text>
                  <TVFocusRow style={styles.heroChoices}>
                    <TVFocusCell row="hero-actions" index={0}><StyledButton {...heroFocus} text="▶ 搜索并播放" onPress={()=>open(hero)} textStyle={styles.navText}/></TVFocusCell>
                    <TVFocusCell row="hero-actions" index={1}><StyledButton {...heroFocus} text="查看详情" onPress={()=>setMetadataOpen(true)} textStyle={styles.navText}/></TVFocusCell>
                    <TVFocusCell row="hero-actions" index={2}><StyledButton {...heroFocus} text={favorited?"★ 已收藏":"☆ 收藏"} onPress={()=>void favoriteHero()} textStyle={styles.navText}/></TVFocusCell>
                  </TVFocusRow>
                </View>
                <TVFocusRow style={styles.heroFooter}>
                  <TVFocusCell row="hero" index={0}><StyledButton {...heroFocus} text="‹" onPress={()=>move(-1)}/></TVFocusCell>
                  <View style={styles.dots}>{heroes.map((item,index)=><View key={item.id} style={{width:index===heroIndex?24:7,height:7,borderRadius:4,backgroundColor:index===heroIndex?"#fff":"#888"}}/>)}</View>
                  <TVFocusCell row="hero" index={1}><StyledButton {...heroFocus} text="›" onPress={()=>move(1)}/></TVFocusCell>
                  <TVFocusCell row="hero" index={2}><StyledButton {...heroFocus} text="查看全部" onPress={()=>router.push({pathname:category?.type==="tv"?"/tv-shows":"/movies",params:{tag:category?.tag||"热门"}})}/></TVFocusCell>
                </TVFocusRow>
              </View>
            )}
            {showRecords&&renderShelf("resume","继续观看",records)}
            {shelves.map(s=>{
              const row=rows[s.key];
              const extra=row&&(row.more||row.error)?(
                <TVFocusCell row={s.key} index={row.items.length}>
                  <StyledButton text={row.loading?"正在加载…":row.error?"加载失败 · 重试":"查看更多"}
                    onPress={()=>more(s)} style={styles.more} textStyle={styles.navText}/>
                </TVFocusCell>
              ):null;
              if(!row||row.loading&&!row.items.length)return <View key={s.key} style={styles.placeholder}>
                <Text style={styles.sectionTitle}>{s.title}</Text><ActivityIndicator color="#aaa"/>
              </View>;
              if(!row.items.length&&!row.error&&!row.more)return null;
              return renderShelf(s.key,s.title,row.items,extra);
            })}
            {NativeModules.OrionSessionCookies?.homeFixtureBase && showHero && fixtureProbePassed && !!detail?.synopsis && !!detail?.actors?.length && !!detail?.directors?.length && rows["movie-hot"]?.items.length>0 && rows["tv-hot"]?.items.length>0 && rows["movie-high"]?.items.length>0 && <View style={{height:2}} onLayout={()=>NativeModules.OrionSessionCookies.reportHomeLayout()}/>}
            {!shelves.length&&!showRecords&&<Text style={styles.message}>当前服务器没有可用的推荐分类</Text>}
          </ScrollView>
        </View>
      )}
    </TVFocusScope>
    {hero&&<Modal visible={metadataOpen} animationType="fade" transparent onRequestClose={()=>setMetadataOpen(false)}>
      <View style={styles.detailBackdrop}>
        <View style={styles.detailPanel}>
          <Image source={api.getImageSource(hero.poster)} resizeMode="contain" style={styles.detailPoster}/>
          <View style={styles.detailBody}>
            <Text style={styles.kicker}>豆瓣影片资料</Text>
            <Text style={styles.heroTitle} numberOfLines={2}>{detail?.title||hero.title}</Text>
            <Text style={styles.heroMeta}>{[detail?.rating||hero.rate?"豆瓣 "+(detail?.rating||hero.rate)+" / 10":null,detail?.year||hero.year,...(detail?.genres||[]),detail?.ratingCount?detail.ratingCount.toLocaleString()+" 人评价":null].filter(Boolean).join(" · ")}</Text>
            {!!detail?.directors?.length&&<Text style={styles.people}>导演：{detail.directors.join(" / ")}</Text>}
            {!!detail?.actors?.length&&<Text style={styles.people}>主演：{detail.actors.join(" / ")}</Text>}
            <ScrollView style={styles.detailPlot}>
              <Text style={styles.description}>{detail?.synopsis||(!metadataSupported||!hero.doubanId?"暂无豆瓣详情":meta?.key===heroKey&&meta.error?"暂时无法读取详情":"正在读取剧情简介…")}</Text>
            </ScrollView>
            <View style={styles.heroChoices}>
              <StyledButton text="▶ 搜索并播放" hasTVPreferredFocus onPress={()=>{setMetadataOpen(false);open(hero);}}/>
              <StyledButton text={favorited?"★ 已收藏":"☆ 收藏"} onPress={()=>void favoriteHero()}/>
              <StyledButton text="返回" onPress={()=>setMetadataOpen(false)}/>
            </View>
          </View>
        </View>
      </View>
    </Modal>}
  </View>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:"#101014",paddingTop:28},
  pageAmbient:{...StyleSheet.absoluteFillObject,width:"100%",height:"100%",opacity:.55},
  detailBackdrop:{flex:1,backgroundColor:"rgba(0,0,0,.8)",alignItems:"center",justifyContent:"center",padding:56},
  detailPanel:{width:"90%",maxHeight:"92%",backgroundColor:"#141922",borderRadius:20,padding:32,flexDirection:"row",gap:32},
  detailPoster:{width:"27%",height:430,borderRadius:12},detailBody:{flex:1,minHeight:420},detailPlot:{maxHeight:230,marginBottom:12},
  nav:{flexDirection:"row",alignItems:"center",paddingHorizontal:48,paddingBottom:16,gap:12},
  brand:{fontSize:34,fontWeight:"800",color:"#fff",marginRight:28},
  navButton:{minWidth:88,borderRadius:28},navText:{fontSize:19,fontWeight:"600"},
  contentGuide:{flex:1},content:{flex:1},contentPadding:{paddingBottom:60},
  hero:{overflow:"hidden",backgroundColor:"#101014",justifyContent:"center",marginBottom:8},
  heroAmbient:{...StyleSheet.absoluteFillObject,width:"100%",height:"100%",opacity:.30},
  heroPoster:{position:"absolute",right:0,top:0,width:"66%",height:"100%"},
  heroTop:{position:"absolute",top:16,left:24,right:24,flexDirection:"row",justifyContent:"space-between"},
  heroFooter:{position:"absolute",left:24,right:24,bottom:16,flexDirection:"row",alignItems:"center",gap:12},
  dots:{flexDirection:"row",gap:7,alignItems:"center"},
  heroText:{width:"58%",paddingHorizontal:48,paddingVertical:30},
  people:{fontSize:18,color:"#ddd",marginBottom:10},description:{fontSize:20,lineHeight:28,color:"#eee",marginBottom:16},
  kicker:{fontSize:19,fontWeight:"700",color:"#a5b4fc",marginBottom:12},
  heroTitle:{fontSize:64,fontWeight:"800",color:"#fff",marginBottom:12},
  heroMeta:{fontSize:22,color:"#ddd",marginBottom:16},
  hint:{fontSize:17,color:"#a0a0ac",marginBottom:16},
  heroChoices:{flexDirection:"row",gap:8},heroChoice:{minWidth:64},
  shelf:{marginBottom:20},sectionTitle:{fontSize:27,fontWeight:"700",color:"#fff",marginLeft:48,marginBottom:4},
  shelfGuide:{width:"100%"},shelfContent:{paddingHorizontal:40,paddingBottom:4,alignItems:"center"},
  placeholder:{marginBottom:20,minHeight:96},more:{marginHorizontal:16,minWidth:150},
  center:{flex:1,alignItems:"center",justifyContent:"center"},message:{fontSize:22,color:"#ddd",padding:40}
});

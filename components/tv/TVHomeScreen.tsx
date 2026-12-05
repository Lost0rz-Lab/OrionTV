import React,{useEffect,useRef,useState,useMemo} from "react";
import {ActivityIndicator,FlatList,Image,NativeModules,ScrollView,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useRouter} from "expo-router";
import {useTVDoubanDetail} from "@/hooks/useTVDoubanDetail";
import {normalizedMediaYear} from "@/utils/tvMediaIdentity";

import {api} from "@/services/api";
import {useTVArtwork} from "@/hooks/useTVArtwork";
import TVCinematicBackground,{TVPageAmbient} from "./TVCinematicBackground";
import {useTVPalette} from "@/hooks/useTVPalette";
import {posterChoice,heroMinHeight} from "@/utils/tvPresentationPolicy";
import {useTVBackdrop} from "@/hooks/useTVBackdrop";
import {channelForFeed,channelFeed} from "@/utils/tvChannels";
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
import TVTopNav,{useTVNav} from "./TVTopNav";
import TVHistoryManager from "./TVHistoryManager";

export default function TVHomeScreen(){
  const router=useRouter(),{width,height}=useWindowDimensions();
  const {definitions,rows,records,more,refreshShelf,refreshRecords,signedIn}=useTVHomeCatalog();
  const screenFocused=useIsFocused();
  const historyScope=JSON.stringify([api.baseURL,storageConfig.scope,storageConfig.getStorageType(),signedIn]);
  const [manageScope,setManageScope]=useState("");
  useEffect(()=>{setManageScope(previous=>previous===historyScope?previous:"");},[historyScope]);
  const managing=signedIn&&manageScope===historyScope;
  const metadataSupported=useSettingsStore(s=>s.serverConfig?.Capabilities?.doubanDetail===true);
  const config=useApiConfig();
  
  const [heroCategory,setHeroCategory]=useState("movie-hot");
  const [heroIndex,setHeroIndex]=useState(0);
  const [heroPaused,setHeroPaused]=useState(false);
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
  const [favorited,setFavorited]=useState(false);
  const category=definitions.find(s=>s.key===heroCategory)||definitions[0];
  const heroItems=category?rows[category.key]?.items:undefined;
  const heroes=useMemo(()=>(heroItems||[]).filter(item=>item.poster).slice(heroBatch*10,heroBatch*10+10),[heroItems,heroBatch]);
  const pool=(heroItems||[]).filter(item=>item.poster);
  const hero=heroes[heroIndex%Math.max(1,heroes.length)];
  const heroKey=hero?JSON.stringify([api.sessionScopeKey,storageConfig.scope,hero.mediaType,hero.id]):"";
  const meta=useTVDoubanDetail(hero?.doubanId,hero?.mediaType||"movie",hero?.title||"",hero?.year||"",signedIn&&screenFocused&&!managing);
  const detail=meta?.data;
  const artwork=useTVArtwork({type:hero?.mediaType||"movie",title:hero?.title||"",year:detail?.year||hero?.year||"",active:signedIn&&screenFocused&&!managing&&!!hero});
  const [failedLogo,setFailedLogo]=useState("");
  const logo=artwork?.logo&&failedLogo!==artwork.logo?artwork.logo:undefined;
  useEffect(()=>{
    let current=true;setFavorited(false);
    if(hero&&signedIn&&screenFocused&&!managing)void FavoriteManager.isFavorited("douban",hero.id).then(value=>{if(current)setFavorited(value);}).catch(()=>{});
    return ()=>{current=false;};
  },[heroKey,signedIn,screenFocused,managing]);
  useEffect(()=>{
    if(!screenFocused||managing||heroPaused||heroes.length<2)return;
    const timer=setInterval(()=>setHeroIndex(i=>(i+1)%heroes.length),7500);
    return ()=>clearInterval(timer);
  },[screenFocused,managing,heroPaused,heroes.length,heroCategory]);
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
        total_episodes:0,search_title:hero.title,year:detail?.year||hero.year||"",mediaType:hero.mediaType,doubanId:hero.doubanId||hero.id});
      if(key===activeHero.current)setFavorited(result);
    }catch{/* retain the last confirmed favorite state */}
  };
  const activeHero=useRef(heroKey);activeHero.current=heroKey;
  const heroImage=hero?api.getImageSource(hero.poster.replace("/s_ratio_poster/public/","/m_ratio_poster/public/")):undefined;
  const [largeFailed,setLargeFailed]=useState("");
  const [tmdbFailed,setTmdbFailed]=useState("");
  const tmdbPoster=artwork?.poster?{uri:artwork.poster}:undefined;
  const original=hero?api.getImageSource(hero.poster):undefined;
  const displayArt=posterChoice(tmdbPoster,heroImage,original,tmdbFailed===tmdbPoster?.uri,largeFailed===heroKey);
  const onPosterError=()=>{if(activeHero.current!==heroKey)return;if(tmdbPoster&&displayArt?.uri===tmdbPoster.uri)setTmdbFailed(tmdbPoster.uri);else if(heroImage&&displayArt?.uri===heroImage.uri)setLargeFailed(heroKey);};
  const backdrop=useTVBackdrop(artwork?.backdrop);
  const {palette,onPalette}=useTVPalette(JSON.stringify([heroKey,backdrop.backdrop,displayArt?.uri]));
  const shelves=[...definitions].sort((a,b)=>(a.key==="tv-hot"?-1:b.key==="tv-hot"?1:0));
  const showHero=!!hero;
  const showRecords=records.length>0;
  const nav=useTVNav("home",signedIn);
  const focusRows=[{key:"nav",count:nav.count},
    ...(showHero?[{key:"hero-top",count:2},{key:"hero-actions",count:2},{key:"hero",count:3}]:[]),
    ...(signedIn?[{key:"history-tools",count:1}]:[]),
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
      {key!=="resume"&&<Text style={styles.sectionTitle}>{title}</Text>}
      <TVFocusRow style={styles.shelfGuide}>
        <FlatList horizontal data={items} keyExtractor={item=>item.source+":"+item.id} renderItem={({item,index})=>card(item,index,key)}
          initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5} showsHorizontalScrollIndicator={false} removeClippedSubviews={false}
          contentContainerStyle={[styles.shelfContent,key==="resume"&&{paddingTop:12,paddingBottom:16}]}
          ListFooterComponent={extra?<>{extra}</>:null}/>
      </TVFocusRow>
    </View>
  );
  if(managing)return <TVHistoryManager key={historyScope} onClose={()=>{setManageScope("");void refreshRecords();}}/>;
  return <View style={styles.screen}>
    {showHero&&<TVPageAmbient palette={palette} backdrop={backdrop.landscape?backdrop.backdrop:undefined} poster={displayArt} onPosterError={onPosterError}/>}
    <TVFocusScope rows={focusRows}>
      <TVTopNav nav={nav} signedIn={signedIn}/>
      {!config.isConfigured||!config.isValid?(
        <View style={styles.center}><Text style={styles.message}>{getApiConfigErrorMessage(config)}</Text></View>
      ):!signedIn?(
        <View style={styles.center}><Text style={styles.message}>请先登录 LibreTV</Text></View>
      ):(
        <View style={styles.contentGuide}>
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false} removeClippedSubviews={false}
            contentContainerStyle={styles.contentPadding}>
            {showHero&&hero&&(
              <View style={[styles.hero,{minHeight:heroMinHeight(height,backdrop.landscape)}]}>
                <TVCinematicBackground palette={palette} onPalette={screenFocused?onPalette:undefined} backdrop={backdrop.backdrop} onBackdropLoad={backdrop.onLoad} onBackdropError={backdrop.onError} poster={displayArt} onPosterError={onPosterError}/>
                <TVFocusRow style={styles.heroTop}>
                  <TVFocusCell row="hero-top" index={0}><StyledButton {...heroFocus} text={(category?.title||"热门电影")+" ▾"} onPress={cycleCategory}/></TVFocusCell>
                  <TVFocusCell row="hero-top" index={1}><StyledButton {...heroFocus} text="换一批" onPress={()=>{if(category){if((heroBatch+1)*10<pool.length){setHeroBatch(b=>b+1);setHeroIndex(0);if(rows[category.key]?.more)more(category);}else if(rows[category.key]?.more){more(category);}else{setHeroBatch(0);setHeroIndex(0);refreshShelf(category);}}}}/></TVFocusCell>
                </TVFocusRow>
                <View style={[styles.heroText,!backdrop.landscape&&styles.compactText]}>
                  <Text style={[styles.kicker,{color:palette.accent}]}>豆瓣 · {category?.title||"精选推荐"}</Text>
                  {logo?<Image source={{uri:logo}} resizeMode="contain" style={{width:"95%",height:108,marginBottom:16}} onError={()=>setFailedLogo(logo)}/>:<Text numberOfLines={2} style={[styles.heroTitle,!backdrop.landscape&&{fontSize:48}]}>{detail?.title||hero.title}</Text>}
                  <Text numberOfLines={2} style={styles.heroMeta}>{[detail?.rating||hero.rate?"豆瓣 "+(detail?.rating||hero.rate)+" / 10":null,detail?.year||hero.year,
                    ...(detail?.genres||[]).slice(0,3),detail?.ratingCount?detail.ratingCount.toLocaleString()+" 人评价":null].filter(Boolean).join("  ·  ")||"热门推荐"}</Text>
                  {!!(detail?.directors?.length||detail?.actors?.length)&&<Text numberOfLines={2} style={styles.people}>{[
                    detail?.directors?.length?"导演："+detail.directors.slice(0,2).join(" / "):null,
                    detail?.actors?.length?"主演："+detail.actors.slice(0,5).join(" / "):null].filter(Boolean).join("   ")}</Text>}
                  <Text numberOfLines={backdrop.landscape?4:3} style={styles.description}>{detail?.synopsis||artwork?.synopsis||(!metadataSupported||!hero.doubanId?"暂无豆瓣详情":meta?.error?"豆瓣详情暂不可用，可直接搜索播放":"正在读取剧情简介…")}</Text>
                  <TVFocusRow style={styles.heroChoices}>
                    <TVFocusCell row="hero-actions" index={0}><StyledButton {...heroFocus} text="查看详情与播放" onPress={()=>open({...hero,year:normalizedMediaYear(hero.year)||normalizedMediaYear(detail?.year)||hero.year})} textStyle={styles.navText}/></TVFocusCell>
                    <TVFocusCell row="hero-actions" index={1}><StyledButton {...heroFocus} text={favorited?"★ 已收藏":"☆ 收藏"} onPress={()=>void favoriteHero()} textStyle={styles.navText}/></TVFocusCell>
                  </TVFocusRow>
                </View>
                <TVFocusRow style={styles.heroFooter}>
                  <TVFocusCell row="hero" index={0}><StyledButton {...heroFocus} text="‹" onPress={()=>move(-1)}/></TVFocusCell>
                  <View style={styles.dots}>{heroes.map((item,index)=><View key={item.id} style={{width:index===heroIndex?24:7,height:7,borderRadius:4,backgroundColor:index===heroIndex?"#fff":"#888"}}/>)}</View>
                  <TVFocusCell row="hero" index={1}><StyledButton {...heroFocus} text="›" onPress={()=>move(1)}/></TVFocusCell>
                  <TVFocusCell row="hero" index={2}><StyledButton {...heroFocus} text="进入频道" onPress={()=>{const feed=channelFeed(channelForFeed(category?.type||"movie",category?.tag));router.push({pathname:feed.type==="tv"?"/tv-shows":"/movies",params:{tag:feed.tag}});}}/></TVFocusCell>
                </TVFocusRow>
              </View>
            )}
            <TVFocusRow style={styles.historyHeader}><Text style={[styles.sectionTitle,{marginLeft:0}]}>继续观看</Text><TVFocusCell row="history-tools" index={0}><StyledButton text="管理历史" onPress={()=>setManageScope(historyScope)}/></TVFocusCell></TVFocusRow>
            {showRecords?renderShelf("resume","继续观看",records):<Text style={{color:"#ddd",paddingHorizontal:48,paddingVertical:12}}>暂无待续播记录</Text>}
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
  hero:{overflow:"hidden",backgroundColor:"transparent",justifyContent:"space-between",marginBottom:8},
  heroAmbient:{...StyleSheet.absoluteFillObject,width:"100%",height:"100%",opacity:.30},
  heroPoster:{position:"absolute",right:0,top:0,width:"66%",height:"100%"},
  heroTop:{paddingHorizontal:24,paddingTop:12,flexDirection:"row",justifyContent:"space-between"},
  heroFooter:{paddingHorizontal:24,paddingBottom:12,flexDirection:"row",alignItems:"center",gap:12},
  dots:{flexDirection:"row",gap:7,alignItems:"center"},
  heroText:{width:"58%",paddingHorizontal:48,paddingVertical:24,flexGrow:1,justifyContent:"center"},compactText:{paddingVertical:10},
  people:{fontSize:18,color:"#ddd",marginBottom:10},description:{fontSize:20,lineHeight:28,color:"#eee",marginBottom:16},
  kicker:{fontSize:19,fontWeight:"700",color:"#a5b4fc",marginBottom:12},
  heroTitle:{fontSize:64,fontWeight:"800",color:"#fff",marginBottom:12},
  heroMeta:{fontSize:22,color:"#ddd",marginBottom:16},
  hint:{fontSize:17,color:"#a0a0ac",marginBottom:16},
  heroChoices:{flexDirection:"row",gap:8},heroChoice:{minWidth:64},
  historyHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:48,paddingVertical:8},
  shelf:{marginBottom:20},sectionTitle:{fontSize:27,fontWeight:"700",color:"#fff",marginLeft:48,marginBottom:4},
  shelfGuide:{width:"100%"},shelfContent:{paddingHorizontal:40,paddingBottom:4,alignItems:"center"},
  placeholder:{marginBottom:20,minHeight:96},more:{marginHorizontal:16,minWidth:150},
  center:{flex:1,alignItems:"center",justifyContent:"center"},message:{fontSize:22,color:"#ddd",padding:40}
});

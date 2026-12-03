import React,{useEffect,useState} from "react";
import {ActivityIndicator,Image,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useRouter} from "expo-router";
import {LinearGradient} from "expo-linear-gradient";
import {api} from "@/services/api";
import {StyledButton} from "@/components/StyledButton";
import VideoCard from "@/components/VideoCard.tv";
import {TVFocusScope,TVFocusRow,TVFocusCell} from "./TVFocusScope";
import {useTVHomeCatalog} from "@/hooks/useTVHomeCatalog";
import {heroItems} from "@/utils/tvNavigation";
import type {RowItem} from "@/stores/homeStore";
import {useApiConfig,getApiConfigErrorMessage} from "@/hooks/useApiConfig";
import useAuthStore from "@/stores/authStore";

export default function TVHomeScreen(){
  const router=useRouter(),{width,height}=useWindowDimensions();
  const {definitions,rows,records,more,refreshRecords,signedIn}=useTVHomeCatalog();
  const config=useApiConfig(),logout=useAuthStore(s=>s.logout);
  const [filter,setFilter]=useState<"all"|"movie"|"tv">("all");
  const [heroTitle,setHeroTitle]=useState("");
  const heroes=heroItems(Object.fromEntries(Object.entries(rows).map(([key,row])=>[key,row.items])));
  const hero=heroes.find(item=>item.title===heroTitle)||heroes[0];
  const shelves=definitions.filter(s=>filter==="all"||s.type===filter);
  const showHero=filter==="all"&&!!hero;
  const showRecords=filter==="all"&&records.length>0;
  const nav=[{label:"首页",action:()=>setFilter("all"),selected:filter==="all"},
    {label:"电影",action:()=>setFilter("movie"),selected:filter==="movie"},
    {label:"电视剧",action:()=>setFilter("tv"),selected:filter==="tv"},
    {label:"搜索",action:()=>router.push("/search")},{label:"收藏",action:()=>router.push("/favorites")},
    {label:"设置",action:()=>router.push("/settings")},
    ...(signedIn?[{label:"退出登录",action:()=>void logout()}]:[])];
  const focusRows=[{key:"nav",count:nav.length},
    ...(showHero?[{key:"hero",count:heroes.length}]:[]),
    ...(showRecords?[{key:"resume",count:records.length}]:[]),
    ...shelves.map(s=>({key:s.key,count:(rows[s.key]?.items.length||0)+
      (rows[s.key]&&(rows[s.key].more||rows[s.key].error)?1:0)}))];
  const open=(item:RowItem)=>router.push({pathname:"/detail",params:{q:item.title,source:item.source,...(item.source!=="douban"?{id:item.id}:{})}});
  const card=(item:RowItem,index:number,row:string)=>(
    <TVFocusCell key={item.source+":"+item.id} row={row} index={index}>
      <VideoCard api={api} id={item.id} source={item.source} title={item.title} poster={item.poster}
        rate={item.rate} year={item.year} progress={item.progress} playTime={item.play_time}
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
        <TVFocusRow style={styles.contentGuide}>
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false} removeClippedSubviews={false}
            contentContainerStyle={styles.contentPadding}>
            {showHero&&hero&&(
              <View style={[styles.hero,{height:Math.max(340,Math.min(480,height*.46))}]}>
                <Image source={api.getImageSource(hero.poster)} resizeMode="cover" blurRadius={24}
                  style={[StyleSheet.absoluteFillObject,{opacity:.28,width:"100%",height:"100%"}]}/>
                <LinearGradient colors={["#101014","rgba(16,16,20,.92)","rgba(16,16,20,.12)"]}
                  start={{x:0,y:.5}} end={{x:1,y:.5}} style={StyleSheet.absoluteFillObject}/>
                <Image source={api.getImageSource(hero.poster)} resizeMode="contain" style={[styles.heroPoster,{width:Math.min(width*.36,490)}]}/>
                <View style={styles.heroText}>
                  <Text style={styles.kicker}>豆瓣 · 精选推荐</Text>
                  <Text numberOfLines={2} style={styles.heroTitle}>{hero.title}</Text>
                  <Text style={styles.heroMeta}>{[hero.year,hero.rate?"豆瓣 "+hero.rate:null].filter(Boolean).join("  ·  ")||"热门推荐"}</Text>
                  <Text style={styles.hint}>左右切换推荐 · 确认进入详情</Text>
                  <TVFocusRow style={styles.heroChoices}>
                    {heroes.map((item,index)=><TVFocusCell key={item.title} row="hero" index={index}>
                      <StyledButton text={String(index+1)} isSelected={hero.title===item.title}
                        onFocus={()=>setHeroTitle(item.title)} onPress={()=>open(item)}
                        style={styles.heroChoice} textStyle={styles.navText}/>
                    </TVFocusCell>)}
                  </TVFocusRow>
                </View>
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
            {!shelves.length&&!showRecords&&<Text style={styles.message}>当前服务器没有可用的推荐分类</Text>}
          </ScrollView>
        </TVFocusRow>
      )}
    </TVFocusScope>
  </View>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:"#101014",paddingTop:28},
  nav:{flexDirection:"row",alignItems:"center",paddingHorizontal:48,paddingBottom:16,gap:12},
  brand:{fontSize:34,fontWeight:"800",color:"#fff",marginRight:28},
  navButton:{minWidth:100},navText:{fontSize:19,fontWeight:"600"},
  contentGuide:{flex:1},content:{flex:1},contentPadding:{paddingBottom:60},
  hero:{marginHorizontal:48,borderRadius:18,overflow:"hidden",backgroundColor:"#202028",justifyContent:"center",marginBottom:24},
  heroPoster:{position:"absolute",right:36,top:24,bottom:24,height:"88%"},
  heroText:{width:"59%",paddingHorizontal:44,paddingVertical:20},
  kicker:{fontSize:19,fontWeight:"700",color:"#a5b4fc",marginBottom:12},
  heroTitle:{fontSize:48,fontWeight:"800",color:"#fff",marginBottom:16},
  heroMeta:{fontSize:22,color:"#ddd",marginBottom:16},
  hint:{fontSize:17,color:"#a0a0ac",marginBottom:16},
  heroChoices:{flexDirection:"row",gap:8},heroChoice:{minWidth:64},
  shelf:{marginBottom:20},sectionTitle:{fontSize:27,fontWeight:"700",color:"#fff",marginLeft:48,marginBottom:4},
  shelfGuide:{width:"100%"},shelfContent:{paddingHorizontal:40,paddingBottom:4,alignItems:"center"},
  placeholder:{marginBottom:20,minHeight:96},more:{marginHorizontal:16,minWidth:150},
  center:{flex:1,alignItems:"center",justifyContent:"center"},message:{fontSize:22,color:"#ddd",padding:40}
});

import React, { useEffect } from "react";
import { View, Text, StyleSheet, Image, ScrollView, ActivityIndicator, Platform, useWindowDimensions } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { StyledButton } from "@/components/StyledButton";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import useDetailStore from "@/stores/detailStore";
import { api } from "@/services/api";
import { FontAwesome } from "@expo/vector-icons";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";

import { TVFocusScope, TVFocusRow, TVFocusCell } from "@/components/tv/TVFocusScope";
import type { SearchResultWithResolution } from "@/stores/detailStore";
import {useDirectSamples,rankDirect} from "@/hooks/useDirectSamples";
import {sampleLabel,sourceSampleKey,directEpisode,directBenchmarkAvailable} from "@/services/directBenchmark";
import {useIsFocused} from "@react-navigation/native";

export default function DetailScreen() {
  const { q, source, id } = useLocalSearchParams<{ q: string; source?: string; id?: string }>();
  const router = useRouter();

  // 响应式布局配置
  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType, spacing } = responsiveConfig;

  const {
    detail,
    searchResults,
    loading,
    error,
    allSourcesLoaded,
    sourceSearchPartial,
    init,
    setDetail,
    isFavorited,
    toggleFavorite,
  } = useDetailStore();

  useEffect(() => {
    if (!q) return;
    void init(q, source, id);
    const owned = useDetailStore.getState().controller;
    return () => { owned?.abort(); };
  }, [init, q, source, id]);

  const handlePlay = (episodeIndex: number) => {
    if (!detail) return;
    router.push({
      pathname: "/play",
      params: {
        // Pass necessary identifiers, the rest will be in the store
        title: detail.title,
        source: detail.source,
        id: detail.id.toString(),
        episodeIndex: episodeIndex.toString(),
      },
    });
  };

  if (loading && !detail) {
    return <VideoLoadingAnimation showProgressBar={false} />;
  }

  if (error) {
    const content = (
      <ThemedView style={[commonStyles.safeContainer, commonStyles.center]}>
        <ThemedText type="subtitle" style={commonStyles.textMedium}>
          {error}
        </ThemedText>
        <StyledButton text="重试" onPress={() => { if (q) void init(q, source, id); }} hasTVPreferredFocus />
      </ThemedView>
    );

    if (deviceType === 'tv') {
      return content;
    }

    return (
      <ResponsiveNavigation>
        <ResponsiveHeader title="详情" showBackButton />
        {content}
      </ResponsiveNavigation>
    );
  }

  if (!detail) {
    const content = (
      <ThemedView style={[commonStyles.safeContainer, commonStyles.center]}>
        <ThemedText type="subtitle">未找到详情信息</ThemedText>
      </ThemedView>
    );

    if (deviceType === 'tv') {
      return content;
    }

    return (
      <ResponsiveNavigation>
        <ResponsiveHeader title="详情" showBackButton />
        {content}
      </ResponsiveNavigation>
    );
  }

  if (Platform.isTV) return <TVDetailContent detail={detail} results={searchResults}
    loadingMore={!allSourcesLoaded} partial={sourceSearchPartial} favorite={isFavorited}
    onSelect={setDetail} onPlay={handlePlay} onFavorite={toggleFavorite}
    onRetry={()=>{if(q)void init(q,source,id);}} />;

  // 动态样式
  const dynamicStyles = createResponsiveStyles(deviceType, spacing);

  const renderDetailContent = () => {
    if (deviceType === 'mobile') {
      // 移动端垂直布局
      return (
        <ScrollView style={dynamicStyles.scrollContainer}>
          {/* 海报和基本信息 */}
          <View style={dynamicStyles.mobileTopContainer}>
            <Image source={api.getImageSource(detail.poster)} style={dynamicStyles.mobilePoster} />
            <View style={dynamicStyles.mobileInfoContainer}>
              <View style={dynamicStyles.titleContainer}>
                <ThemedText style={dynamicStyles.title} numberOfLines={2}>
                  {detail.title}
                </ThemedText>
                <StyledButton onPress={toggleFavorite} variant="ghost" style={dynamicStyles.favoriteButton}>
                  <FontAwesome
                    name={isFavorited ? "heart" : "heart-o"}
                    size={20}
                    color={isFavorited ? "#feff5f" : "#ccc"}
                  />
                </StyledButton>
              </View>
              <View style={dynamicStyles.metaContainer}>
                <ThemedText style={dynamicStyles.metaText}>{detail.year}</ThemedText>
                <ThemedText style={dynamicStyles.metaText}>{detail.type_name}</ThemedText>
              </View>
            </View>
          </View>

          {/* 描述 */}
          <View style={dynamicStyles.descriptionContainer}>
            <ThemedText style={dynamicStyles.description}>{detail.desc}</ThemedText>
          </View>

          {/* 播放源 */}
          <View style={dynamicStyles.sourcesContainer}>
            <View style={dynamicStyles.sourcesTitleContainer}>
              <ThemedText style={dynamicStyles.sourcesTitle}>播放源 ({searchResults.length})</ThemedText>
              {!allSourcesLoaded && <ActivityIndicator style={{ marginLeft: 10 }} />}
                {allSourcesLoaded && sourceSearchPartial && <StyledButton text="部分来源未响应 · 重试" onPress={() => { if (q) void init(q, source, id); }} />}
            </View>
            <View style={dynamicStyles.sourceList}>
              {searchResults.map((item, index) => {
                const isSelected = detail?.source === item.source;
                return (
                  <StyledButton
                    key={index}
                    onPress={() => setDetail(item)}
                    isSelected={isSelected}
                    style={dynamicStyles.sourceButton}
                  >
                    <ThemedText style={dynamicStyles.sourceButtonText}>{item.source_name}</ThemedText>
                    {item.episodes.length > 1 && (
                      <View style={[dynamicStyles.badge, isSelected && dynamicStyles.selectedBadge]}>
                        <Text style={dynamicStyles.badgeText}>
                          {item.episodes.length > 99 ? "99+" : `${item.episodes.length}`} 集
                        </Text>
                      </View>
                    )}
                    {item.resolution && (
                      <View style={[dynamicStyles.badge, { backgroundColor: "#666" }, isSelected && dynamicStyles.selectedBadge]}>
                        <Text style={dynamicStyles.badgeText}>{item.resolution}</Text>
                      </View>
                    )}
                  </StyledButton>
                );
              })}
            </View>
          </View>

          {/* 剧集列表 */}
          <View style={dynamicStyles.episodesContainer}>
            <ThemedText style={dynamicStyles.episodesTitle}>播放列表</ThemedText>
            <View style={dynamicStyles.episodeList}>
              {detail.episodes.map((episode, index) => (
                <StyledButton
                  key={index}
                  style={dynamicStyles.episodeButton}
                  onPress={() => handlePlay(index)}
                  text={`第 ${index + 1} 集`}
                  textStyle={dynamicStyles.episodeButtonText}
                />
              ))}
            </View>
          </View>
        </ScrollView>
      );
    } else {
      // 平板和TV端水平布局
      return (
        <ScrollView style={dynamicStyles.scrollContainer}>
          <View style={dynamicStyles.topContainer}>
            <Image source={api.getImageSource(detail.poster)} style={dynamicStyles.poster} />
            <View style={dynamicStyles.infoContainer}>
              <View style={dynamicStyles.titleContainer}>
                <ThemedText style={dynamicStyles.title} numberOfLines={1} ellipsizeMode="tail">
                  {detail.title}
                </ThemedText>
                <StyledButton onPress={toggleFavorite} variant="ghost" style={dynamicStyles.favoriteButton}>
                  <FontAwesome
                    name={isFavorited ? "heart" : "heart-o"}
                    size={24}
                    color={isFavorited ? "#feff5f" : "#ccc"}
                  />
                </StyledButton>
              </View>
              <View style={dynamicStyles.metaContainer}>
                <ThemedText style={dynamicStyles.metaText}>{detail.year}</ThemedText>
                <ThemedText style={dynamicStyles.metaText}>{detail.type_name}</ThemedText>
              </View>

              <ScrollView style={dynamicStyles.descriptionScrollView}>
                <ThemedText style={dynamicStyles.description}>{detail.desc}</ThemedText>
              </ScrollView>
            </View>
          </View>

          <View style={dynamicStyles.bottomContainer}>
            <View style={dynamicStyles.sourcesContainer}>
              <View style={dynamicStyles.sourcesTitleContainer}>
                <ThemedText style={dynamicStyles.sourcesTitle}>选择播放源 共 {searchResults.length} 个</ThemedText>
                {!allSourcesLoaded && <ActivityIndicator style={{ marginLeft: 10 }} />}
                {allSourcesLoaded && sourceSearchPartial && <StyledButton text="部分来源未响应 · 重试" onPress={() => { if (q) void init(q, source, id); }} />}
              </View>
              <View style={dynamicStyles.sourceList}>
                {searchResults.map((item, index) => {
                  const isSelected = detail?.source === item.source;
                  return (
                    <StyledButton
                      key={index}
                      onPress={() => setDetail(item)}
                      hasTVPreferredFocus={index === 0}
                      isSelected={isSelected}
                      style={dynamicStyles.sourceButton}
                    >
                      <ThemedText style={dynamicStyles.sourceButtonText}>{item.source_name}</ThemedText>
                      {item.episodes.length > 1 && (
                        <View style={[dynamicStyles.badge, isSelected && dynamicStyles.selectedBadge]}>
                          <Text style={dynamicStyles.badgeText}>
                            {item.episodes.length > 99 ? "99+" : `${item.episodes.length}`} 集
                          </Text>
                        </View>
                      )}
                      {item.resolution && (
                        <View style={[dynamicStyles.badge, { backgroundColor: "#666" }, isSelected && dynamicStyles.selectedBadge]}>
                          <Text style={dynamicStyles.badgeText}>{item.resolution}</Text>
                        </View>
                      )}
                    </StyledButton>
                  );
                })}
              </View>
            </View>
            <View style={dynamicStyles.episodesContainer}>
              <ThemedText style={dynamicStyles.episodesTitle}>播放列表</ThemedText>
              <ScrollView contentContainerStyle={dynamicStyles.episodeList}>
                {detail.episodes.map((episode, index) => (
                  <StyledButton
                    key={index}
                    style={dynamicStyles.episodeButton}
                    onPress={() => handlePlay(index)}
                    text={`第 ${index + 1} 集`}
                    textStyle={dynamicStyles.episodeButtonText}
                  />
                ))}
              </ScrollView>
            </View>
          </View>
        </ScrollView>
      );
    }
  };

  const content = (
    <ThemedView style={[commonStyles.container, { paddingTop: deviceType === 'tv' ? 40 : 0 }]}>
      {renderDetailContent()}
    </ThemedView>
  );

  // 根据设备类型决定是否包装在响应式导航中
  if (deviceType === 'tv') {
    return content;
  }

  return (
    <ResponsiveNavigation>
      <ResponsiveHeader title={detail?.title || "详情"} showBackButton />
      {content}
    </ResponsiveNavigation>
  );
}

// Explicit rows for TV: no flex-wrap geometry dependency, including partial last rows.
function TVDetailContent({detail,results,loadingMore,partial,favorite,onSelect,onPlay,onFavorite,onRetry}:{
  detail:SearchResultWithResolution;results:SearchResultWithResolution[];loadingMore:boolean;partial:boolean;favorite:boolean;
  onSelect:(item:SearchResultWithResolution)=>void;onPlay:(index:number)=>void;onFavorite:()=>void;onRetry:()=>void;
}){
  const {width}=useWindowDimensions();
  const focused=useIsFocused();
  const samples=useDirectSamples(results,0,focused&&api.isLibreTV);
  const [order,setOrder]=React.useState<string[]>([]);
  const ordered=[...results].sort((a,b)=>{
    const x=order.indexOf(a.source+":"+a.id),y=order.indexOf(b.source+":"+b.id);
    return (x<0?Number.MAX_SAFE_INTEGER:x)-(y<0?Number.MAX_SAFE_INTEGER:y);
  });
  const sourceColumns=Math.max(2,Math.floor((width-96)/292));
  const episodeColumns=Math.max(3,Math.floor((width-96)/128));
  const chunk=<T,>(items:T[],size:number)=>Array.from({length:Math.ceil(items.length/size)},(_,i)=>items.slice(i*size,(i+1)*size));
  const sourceRows=chunk(ordered,sourceColumns);
  const episodeRows=chunk(detail.episodes,episodeColumns);
  const focusRows=[{key:"actions",count:partial&&!loadingMore?3:2},
    ...sourceRows.map((r,i)=>({key:"source"+i,count:r.length})),
    ...episodeRows.map((r,i)=>({key:"episode"+i,count:r.length}))];
  return <ThemedView style={{flex:1,paddingTop:36}}>
    <TVFocusScope rows={focusRows}>
      <ScrollView removeClippedSubviews={false} contentContainerStyle={{paddingHorizontal:48,paddingBottom:64}}>
        <View style={{flexDirection:"row",gap:28,marginBottom:24}}>
          <Image source={api.getImageSource(detail.poster)} style={{width:192,height:288,borderRadius:12,backgroundColor:"#24242a"}}/>
          <View style={{flex:1}}>
            <ThemedText style={{fontSize:40,fontWeight:"700"}} numberOfLines={2}>{detail.title}</ThemedText>
            <ThemedText style={{fontSize:20,color:"#aaa",marginVertical:12}}>{[detail.year,detail.type_name].filter(Boolean).join(" · ")}</ThemedText>
            <ThemedText numberOfLines={5} style={{fontSize:18,lineHeight:28,color:"#ccc"}}>{detail.desc}</ThemedText>
            <TVFocusRow style={{flexDirection:"row",gap:12,marginTop:14}}>
              <TVFocusCell row="actions" index={0}><StyledButton text={favorite?"已收藏":"收藏"} onPress={onFavorite}/></TVFocusCell>
              <TVFocusCell row="actions" index={1}><StyledButton text="按直连速度排序" onPress={()=>setOrder(rankDirect(results,samples,0).map(x=>x.source+":"+x.id))}/></TVFocusCell>
              {partial&&!loadingMore&&<TVFocusCell row="actions" index={2}><StyledButton text="补充片源 · 重试" onPress={onRetry}/></TVFocusCell>}
            </TVFocusRow>
          </View>
        </View>
        <View style={{flexDirection:"row",alignItems:"center",gap:12,marginBottom:12}}>
          <ThemedText style={{fontSize:26,fontWeight:"700"}}>播放来源 · {results.length}</ThemedText>
          {api.isLibreTV&&<ThemedText style={{fontSize:16,color:"#aaa"}}>Apple TV 本机 · 首集直连测速</ThemedText>}
          {loadingMore&&<ActivityIndicator/>}
        </View>
        {sourceRows.map((row,r)=><TVFocusRow key={"source"+r} style={{flexDirection:"row",gap:12,marginBottom:10,width:"100%"}}>
          {row.map((item,i)=><TVFocusCell key={item.source+":"+item.id} row={"source"+r} index={i}>
            <StyledButton style={{width:280}} onPress={()=>onSelect(item)} isSelected={detail.source===item.source}>
              <View style={{flex:1}}><ThemedText numberOfLines={1} style={{fontSize:18}}>{item.source_name}</ThemedText>
              <ThemedText style={{fontSize:15,color:"#ccc"}}>{item.episodes.length} 集</ThemedText>
              {api.isLibreTV&&<ThemedText numberOfLines={2} style={{fontSize:15,color:"#a7d9c5"}}>{!directEpisode(item,0)?"无 HTTPS 直连":!directBenchmarkAvailable()?"本机测速不可用":sampleLabel(samples[sourceSampleKey(item,0)])}</ThemedText>}</View>
            </StyledButton>
          </TVFocusCell>)}
        </TVFocusRow>)}
        <ThemedText style={{fontSize:26,fontWeight:"700",marginTop:24,marginBottom:12}}>选集 · {detail.episodes.length}</ThemedText>
        {episodeRows.map((row,r)=><TVFocusRow key={"episode"+r} style={{flexDirection:"row",gap:10,marginBottom:10,width:"100%"}}>
          {row.map((_url,i)=><TVFocusCell key={i} row={"episode"+r} index={i}>
            <StyledButton style={{width:118}} text={detail.episodes.length===1?"播放":String(r*episodeColumns+i+1)}
              onPress={()=>onPlay(r*episodeColumns+i)}/>
          </TVFocusCell>)}
        </TVFocusRow>)}
        {!detail.episodes.length&&<ThemedText>当前来源暂无可播放剧集，请切换来源。</ThemedText>}
      </ScrollView>
    </TVFocusScope>
  </ThemedView>;
}

const createResponsiveStyles = (deviceType: string, spacing: number) => {
  const isTV = deviceType === 'tv';
  const isTablet = deviceType === 'tablet';
  const isMobile = deviceType === 'mobile';

  return StyleSheet.create({
    scrollContainer: {
      flex: 1,
    },
    
    // 移动端专用样式
    mobileTopContainer: {
      paddingHorizontal: spacing,
      paddingTop: spacing,
      paddingBottom: spacing / 2,
    },
    mobilePoster: {
      width: '100%',
      height: 280,
      borderRadius: 8,
      alignSelf: 'center',
      marginBottom: spacing,
    },
    mobileInfoContainer: {
      flex: 1,
    },
    descriptionContainer: {
      paddingHorizontal: spacing,
      paddingBottom: spacing,
    },

    // 平板和TV端样式
    topContainer: {
      flexDirection: "row",
      padding: spacing,
    },
    poster: {
      width: isTV ? 200 : 160,
      height: isTV ? 300 : 240,
      borderRadius: 8,
    },
    infoContainer: {
      flex: 1,
      marginLeft: spacing,
      justifyContent: "flex-start",
    },
    descriptionScrollView: {
      height: 150,
    },

    // 通用样式
    titleContainer: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: spacing / 2,
    },
    title: {
      paddingTop: 16,
      fontSize: isMobile ? 20 : isTablet ? 24 : 28,
      fontWeight: "bold",
      flexShrink: 1,
      color: 'white',
    },
    favoriteButton: {
      padding: 10,
      marginLeft: 10,
      backgroundColor: "transparent",
    },
    metaContainer: {
      flexDirection: "row",
      marginBottom: spacing / 2,
    },
    metaText: {
      color: "#aaa",
      marginRight: spacing / 2,
      fontSize: isMobile ? 12 : 14,
    },
    description: {
      fontSize: isMobile ? 13 : 14,
      color: "#ccc",
      lineHeight: isMobile ? 18 : 22,
    },

    // 播放源和剧集样式
    bottomContainer: {
      paddingHorizontal: spacing,
    },
    sourcesContainer: {
      marginTop: spacing,
    },
    sourcesTitleContainer: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: spacing / 2,
    },
    sourcesTitle: {
      fontSize: isMobile ? 16 : isTablet ? 18 : 20,
      fontWeight: "bold",
      color: 'white',
    },
    sourceList: {
      flexDirection: "row",
      flexWrap: "wrap",
    },
    sourceButton: {
      margin: isMobile ? 4 : 8,
      minHeight: isMobile ? 36 : 44,
    },
    sourceButtonText: {
      color: "white",
      fontSize: isMobile ? 14 : 16,
    },
    badge: {
      backgroundColor: "#666",
      borderRadius: 10,
      paddingHorizontal: 6,
      paddingVertical: 2,
      marginLeft: 8,
    },
    badgeText: {
      color: "#fff",
      fontSize: isMobile ? 10 : 12,
      fontWeight: "bold",
      paddingBottom: 2.5,
    },
    selectedBadge: {
      backgroundColor: "#4c4c4c",
    },

    episodesContainer: {
      marginTop: spacing,
      paddingBottom: spacing * 2,
    },
    episodesTitle: {
      fontSize: isMobile ? 16 : isTablet ? 18 : 20,
      fontWeight: "bold",
      marginBottom: spacing / 2,
      color: 'white',
    },
    episodeList: {
      flexDirection: "row",
      flexWrap: "wrap",
    },
    episodeButton: {
      margin: isMobile ? 3 : 5,
      minHeight: isMobile ? 32 : 36,
    },
    episodeButtonText: {
      color: "white",
      fontSize: isMobile ? 12 : 14,
    },
  });
};

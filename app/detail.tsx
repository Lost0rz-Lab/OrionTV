import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Image, ScrollView, ActivityIndicator, Platform } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {useIsFocused} from "@react-navigation/native";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { StyledButton } from "@/components/StyledButton";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import useDetailStore from "@/stores/detailStore";
import { api } from "@/services/api";
import {createSelectionHandoff} from "@/services/tvSelectionHandoff";
import {catalogOrigin,readCatalogAssociation,beginCatalogRelink,catalogAssociationPolicy} from "@/services/tvCatalogAssociation";
import {requestDoubanSubject} from "@/services/tvDoubanSubject";
import {storageConfig} from "@/services/storageConfig";
import useAuthStore from "@/stores/authStore";
import {useSettingsStore} from "@/stores/settingsStore";
import { FontAwesome } from "@expo/vector-icons";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";

import TVCinematicDetail from "@/components/tv/TVCinematicDetail";
import TVCatalogRecovery from "@/components/tv/TVCatalogRecovery";
import { validCatalogIdentity,recoverCatalogIdentity } from "@/utils/tvMediaIdentity";
import type {SearchResultWithResolution} from "@/stores/detailStore";

export default function DetailScreen() {
  const { q, source, id, doubanId, mediaType, year, catalogPoster, workSelection,candidateToken } = useLocalSearchParams<{ q: string; source?: string; id?: string; doubanId?:string; mediaType?:string; year?:string; catalogPoster?:string; workSelection?:string;candidateToken?:string }>();
  const router = useRouter(),focused=useIsFocused();
  const base=useSettingsStore(s=>s.apiBaseUrl),signedIn=useAuthStore(s=>s.isLoggedIn);
  const originalCatalog=Platform.isTV&&source==="douban";
  const origin=originalCatalog&&api.isLibreTV?catalogOrigin(doubanId,q,mediaType):undefined;
  const association=readCatalogAssociation(origin);
  const associationPolicy=catalogAssociationPolicy(association);
  const catalogRoute=originalCatalog&&!association;
  const discoveryTitle=association?.title||q,discoverySource=association?.source||source,discoveryId=association?.id||id;
  const effectiveMediaType=mediaType==="movie"||mediaType==="tv"?mediaType:undefined;
  const initialIdentity = association?associationPolicy.identity:Platform.isTV && (catalogRoute||workSelection==="1") ? validCatalogIdentity(q,effectiveMediaType,year,catalogRoute?doubanId:undefined) : undefined;
  const identityKey=JSON.stringify([base,api.sessionScopeKey,storageConfig.scope,signedIn,q,mediaType,year,doubanId]);
  const canRecover=catalogRoute&&!initialIdentity&&typeof q==="string"&&!!q.trim()&&typeof doubanId==="string"&&/^\d{4,15}$/.test(doubanId);
  const [recovery,setRecovery]=useState<{key:string;identity?:ReturnType<typeof recoverCatalogIdentity>}|null>(null);
  useEffect(()=>{
    if(!canRecover||!focused||!signedIn||recovery?.key===identityKey)return;
    const controller=new AbortController();let current=true;
    const finish=(identity?:ReturnType<typeof recoverCatalogIdentity>)=>{if(current){current=false;clearTimeout(timer);setRecovery({key:identityKey,identity});}};
    const timer=setTimeout(()=>{controller.abort();finish();},10000);
    const probeTypes:("movie"|"tv")[]=effectiveMediaType?[effectiveMediaType]:["movie","tv"];
    void (async()=>{
      for(const kind of probeTypes){
        if(!current)return;
        try{
          const entry=await requestDoubanSubject(doubanId!,kind,controller.signal);
          const recovered=recoverCatalogIdentity(q,kind,doubanId,entry.data);
          if(recovered){finish(recovered);return;}
        }catch{/* try next candidate kind for legacy favorites */}
      }
      finish();
    })();
    return ()=>{current=false;clearTimeout(timer);controller.abort();};
  },[identityKey,canRecover,focused,signedIn,recovery?.key,effectiveMediaType,doubanId,q]);
  const identity=initialIdentity||(canRecover&&recovery?.key===identityKey?recovery.identity:undefined);
  const recovering=canRecover&&signedIn&&recovery?.key!==identityKey;
  const invalidCatalog=catalogRoute&&!identity;
  const searchCandidates=()=>{if(typeof q==="string"&&q.trim())router.push({pathname:"/search",params:{initialQuery:q,...(origin?{relinkToken:beginCatalogRelink(origin)}:{})}});};

  // 响应式布局配置
  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType, spacing } = responsiveConfig;

  const {
    detail: storedDetail,
    controller,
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

  const routeKey=JSON.stringify([identityKey,q,source,id,mediaType,year,doubanId,workSelection,candidateToken,identity?.year,association]);
  const owned=useRef<AbortController|null>(null);
  const [request,setRequest]=useState<{key:string;controller:AbortController|null}|null>(null);
  const startDiscovery=(forceRefresh=false)=>{
    if(!q||invalidCatalog||Platform.isTV&&(!focused||!signedIn))return;
    const favContext={
      doubanId:identity?.doubanId||(typeof doubanId==="string"&&/^\d{4,15}$/.test(doubanId)?doubanId:undefined),
      mediaType:identity?.type||effectiveMediaType,
      cover:typeof catalogPoster==="string"?catalogPoster:undefined,
      year:identity?.year||(typeof year==="string"?year:undefined),
    };
    void init(discoveryTitle,discoverySource,discoveryId,identity,association?associationPolicy.sourceOnly:workSelection==="1"&&!identity,forceRefresh||!!association,association?undefined:candidateToken,favContext);
    const current=useDetailStore.getState().controller;
    owned.current=current;
    setRequest({key:routeKey,controller:current});
  };
  useEffect(()=>{
    startDiscovery();
    return ()=>{owned.current?.abort();owned.current=null;};
  },[init,routeKey]);
  // A nested detail may replace the shared store while this screen stays mounted.
  useEffect(()=>{
    if(!Platform.isTV)return;
    const live=useDetailStore.getState();
    if(!focused){if(owned.current&&!live.allSourcesLoaded)owned.current.abort();return;}
    if(q&&(owned.current!==live.controller||owned.current?.signal.aborted&&!live.allSourcesLoaded))startDiscovery();
  },[focused,routeKey]);
  // Do not render or play another route's stale detail from the shared store.
  const ready=request?.key===routeKey&&request.controller===controller&&useDetailStore.getState().sessionScope===api.sessionScopeKey;
  const detail=Platform.isTV&&!ready?null:storedDetail;
  const handlePlay=(episodeIndex:number,position?:number,chosen?:SearchResultWithResolution,explicit=false,passedSamples?:Record<string,import("@/services/directBenchmark").DirectSample>)=>{
    const target=chosen||detail;
    if(!target||episodeIndex<0||episodeIndex>=target.episodes.length)return;
    let playbackToken:string|undefined;
    if(Platform.isTV&&api.isLibreTV){
      const live=useDetailStore.getState(),selected=live.searchResults.find(x=>x.source===target.source&&String(x.id)===String(target.id)&&x.title===target.title);
      if(!ready||live.controller!==request?.controller||live.sessionScope!==api.sessionScopeKey||!selected?.episodes[episodeIndex]||(catalogRoute&&(!live.allSourcesLoaded||live.sourceSearchPartial)&&!explicit))return;
      const alternatives=catalogRoute?(live.allSourcesLoaded&&!live.sourceSearchPartial?live.searchResults:[]):live.searchResults;
      playbackToken=createSelectionHandoff("play",selected,alternatives,passedSamples);
    }
    if(chosen&&detail&&(chosen.source!==detail.source||String(chosen.id)!==String(detail.id)))void setDetail(chosen).catch(()=>{});
    router.push({pathname:"/play",params:{title:target.title,source:target.source,id:String(target.id),
      episodeIndex:String(episodeIndex),...(position!==undefined?{position:String(position)}:{}),...(playbackToken?{playbackToken}:{})}});
  };
  if(invalidCatalog)return <TVCatalogRecovery title={typeof q==="string"?q:"推荐影片"} mediaType={mediaType}
    poster={typeof catalogPoster==="string"?catalogPoster:undefined} recovering={recovering}
    onSearch={searchCandidates} onBack={()=>router.back()}/>;
  if(Platform.isTV&&(identity||detail))return <TVCinematicDetail key={routeKey} detail={detail} results={ready?searchResults:[]}
    identity={identity} catalogRoute={catalogRoute} initialSourcePinned={association?associationPolicy.initialSourcePinned:!!source&&source!=="douban"&&!!id&&workSelection!=="1"} catalogPoster={!association&&typeof catalogPoster==="string"?catalogPoster:undefined} associationLabel={association?"已手动关联 · "+association.title:undefined} searchLabel={origin?"重新搜索关联":"重新选择影片"}
    discoveryError={ready?error:null} onBack={()=>router.back()} loadingMore={!ready||!allSourcesLoaded}
    partial={ready&&sourceSearchPartial} favorite={ready&&isFavorited}
    onSelect={setDetail} onPlay={handlePlay} onFavorite={toggleFavorite} onRetry={()=>startDiscovery(true)} onSearch={searchCandidates}/>;

  if (loading && !detail) {
    return <VideoLoadingAnimation showProgressBar={false} />;
  }

  if (error) {
    const content = (
      <ThemedView style={[commonStyles.safeContainer, commonStyles.center]}>
        <ThemedText type="subtitle" style={commonStyles.textMedium}>
          {error}
        </ThemedText>
        <StyledButton text="重试" onPress={() => { startDiscovery(true); }} hasTVPreferredFocus />
        {Platform.isTV&&<StyledButton text="重新搜索关联" onPress={searchCandidates}/>}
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
        {Platform.isTV&&<StyledButton text="重新搜索关联" onPress={searchCandidates} hasTVPreferredFocus/>}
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
                {allSourcesLoaded && sourceSearchPartial && <StyledButton text="部分来源未响应 · 重试" onPress={() => { startDiscovery(true); }} />}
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
                {allSourcesLoaded && sourceSearchPartial && <StyledButton text="部分来源未响应 · 重试" onPress={() => { startDiscovery(true); }} />}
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

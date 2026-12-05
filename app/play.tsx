import { StyledButton } from "@/components/StyledButton";
import {api} from "@/services/api";
import useAuthStore from "@/stores/authStore";
import {useSettingsStore} from "@/stores/settingsStore";
import React, { useEffect, useRef, useCallback, memo, useMemo } from "react";
import { StyleSheet, TouchableOpacity, BackHandler, AppState, AppStateStatus, View, Pressable, TVEventControl } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {useIsFocused} from "@react-navigation/native";
import { Video } from "expo-av";
import { useKeepAwake } from "expo-keep-awake";
import { ThemedView } from "@/components/ThemedView";
import { PlayerControls } from "@/components/PlayerControls";
import { EpisodeSelectionModal } from "@/components/EpisodeSelectionModal";
import { SourceSelectionModal } from "@/components/SourceSelectionModal";
import { SpeedSelectionModal } from "@/components/SpeedSelectionModal";
import { SeekingBar } from "@/components/SeekingBar";
// import { NextEpisodeOverlay } from "@/components/NextEpisodeOverlay";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import useDetailStore from "@/stores/detailStore";
import { useTVRemoteHandler } from "@/hooks/useTVRemoteHandler";
import {TVFocusGate,isNativeTV} from "@/components/tv/TVFocusGate";
import Toast from "react-native-toast-message";
import usePlayerStore, { selectCurrentEpisode } from "@/stores/playerStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { useVideoHandlers } from "@/hooks/useVideoHandlers";
import Logger from '@/utils/Logger';

const logger = Logger.withTag('PlayScreen');

// 优化的加载动画组件
const LoadingContainer = memo(
  ({ style, currentEpisode }: { style: any; currentEpisode: { url: string; title: string } | undefined }) => {
    logger.info(
      `[PERF] Video component NOT rendered - waiting for valid URL. currentEpisode: ${!!currentEpisode}, url: ${
        currentEpisode?.url ? "exists" : "missing"
      }`
    );
    return (
      <View style={style}>
        <VideoLoadingAnimation showProgressBar />
      </View>
    );
  }
);

LoadingContainer.displayName = "LoadingContainer";

// 移到组件外部避免重复创建
const createResponsiveStyles = (deviceType: string) => {
  const isMobile = deviceType === "mobile";
  const isTablet = deviceType === "tablet";

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: "black",
      // 移动端和平板端可能需要状态栏处理
      ...(isMobile || isTablet ? { paddingTop: 0 } : {}),
    },
    videoContainer: {
      ...StyleSheet.absoluteFillObject,
      // 为触摸设备添加更多的交互区域
      ...(isMobile || isTablet ? { zIndex: 1 } : {}),
    },
    videoPlayer: {
      ...StyleSheet.absoluteFillObject,
    },
    loadingContainer: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: "rgba(0, 0, 0, 0.8)",
      justifyContent: "center",
      alignItems: "center",
      zIndex: 10,
    },
  });
};

export default function PlayScreen() {
  const videoRef = useRef<Video>(null);
  const router = useRouter();
  const routeFocused=useIsFocused();
  useKeepAwake();

  // 响应式布局配置
  const { deviceType } = useResponsiveLayout();

  const {
    episodeIndex: episodeIndexStr,
    position: positionStr,
    source: sourceStr,
    id: videoId,
    title: videoTitle,playbackToken,
  } = useLocalSearchParams<{
    episodeIndex: string;
    position?: string;
    source?: string;
    id?: string;
    title?: string;playbackToken?:string;
  }>();
  const episodeIndex = parseInt(episodeIndexStr || "0", 10);
  const position = positionStr ? parseInt(positionStr, 10) : undefined;

  const routeDetail = useDetailStore(s=>s.detail);
  const detail=usePlayerStore(s=>s.playbackDetail);
  const playbackError=usePlayerStore(s=>s.playbackError);
  const playbackGeneration=usePlayerStore(s=>s.playbackGeneration),currentEpisodeIndex=usePlayerStore(s=>s.currentEpisodeIndex);
  const base=useSettingsStore(s=>s.apiBaseUrl),signedIn=useAuthStore(s=>s.isLoggedIn);
  const sessionKey=api.sessionScopeKey;
  const source = sourceStr || (!api.isLibreTV?routeDetail?.source:undefined);
  const id = videoId || (!api.isLibreTV?routeDetail?.id.toString():undefined);
  const title = videoTitle || (!api.isLibreTV?routeDetail?.title:undefined);
  const isLoading=usePlayerStore(s=>s.isLoading),showControls=usePlayerStore(s=>s.showControls),initialPosition=usePlayerStore(s=>s.initialPosition),introEndTime=usePlayerStore(s=>s.introEndTime),playbackRate=usePlayerStore(s=>s.playbackRate);
  const setVideoRef=usePlayerStore(s=>s.setVideoRef),handlePlaybackStatusUpdate=usePlayerStore(s=>s.handlePlaybackStatusUpdate),setShowControls=usePlayerStore(s=>s.setShowControls),reset=usePlayerStore(s=>s.reset),loadVideo=usePlayerStore(s=>s.loadVideo);
  const currentEpisode = usePlayerStore(selectCurrentEpisode);

  // 使用Video事件处理hook
  const { videoProps } = useVideoHandlers({
    videoRef,
    currentEpisode,
    initialPosition,
    introEndTime,
    playbackRate,
    handlePlaybackStatusUpdate,
    deviceType,
    detail: detail || undefined,
  });

  // TV遥控器处理 - 总是调用hook，但根据设备类型决定是否使用结果
  const progressFocused=useRef(false);
  const modalOpen=usePlayerStore(s=>s.showEpisodeModal||s.showSourceModal||s.showSpeedModal);
  const tvRemoteHandler = useTVRemoteHandler(progressFocused,routeFocused);
  const onProgressFocus=useCallback((focused:boolean)=>{progressFocused.current=focused;},[]);

  // 优化的动态样式 - 使用useMemo避免重复计算
  const dynamicStyles = useMemo(() => createResponsiveStyles(deviceType), [deviceType]);

  useEffect(() => {
    const perfStart = performance.now();
    logger.info(`[PERF] PlayScreen useEffect START - source: ${source}, id: ${id}, title: ${title}`);

    setVideoRef(videoRef);
    if (source && id && title) {
      logger.info(`[PERF] Calling loadVideo with episodeIndex: ${episodeIndex}, position: ${position}`);
      loadVideo({ source, id, episodeIndex, position, title,playbackToken });
    } else {
      logger.info(`[PERF] Missing required params - source: ${!!source}, id: ${!!id}, title: ${!!title}`);
    }

    const perfEnd = performance.now();
    logger.info(`[PERF] PlayScreen useEffect END - took ${(perfEnd - perfStart).toFixed(2)}ms`);

    return () => {
      logger.info(`[PERF] PlayScreen unmounting - calling reset()`);
      reset(); // Reset state when component unmounts
    };
  }, [episodeIndex, source, position, setVideoRef, reset, loadVideo, id, title,playbackToken]);

  // 优化的屏幕点击处理
  const onScreenPress = useCallback(() => {
    if (deviceType === "tv") {
      tvRemoteHandler.onScreenPress();
    } else {
      setShowControls(!showControls);
    }
  }, [deviceType, tvRemoteHandler, setShowControls, showControls]);

  useEffect(()=>{
    const state=usePlayerStore.getState();
    if((state.playbackScope&&!state.isPlaybackScopeCurrent())||(api.isLibreTV&&!signedIn)){
      void videoRef.current?.unloadAsync().catch(()=>{});reset();router.back();
    }
  },[base,signedIn,sessionKey,reset,router]);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === "background" || nextAppState === "inactive") {
        usePlayerStore.getState()._savePlayRecord({}, {immediate:true});
        void videoRef.current?.pauseAsync().catch(()=>{});
      }
    };

    const subscription = AppState.addEventListener("change", handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if(!routeFocused)return;
    if(isNativeTV)TVEventControl.enableTVMenuKey();
    const backAction = () => {
      if(isNativeTV&&useAuthStore.getState().isLoginModalVisible)return true;
      if(isNativeTV){
        const state=usePlayerStore.getState();
        if(state.showEpisodeModal){state.setShowEpisodeModal(false);return true;}
        if(state.showSourceModal){state.setShowSourceModal(false);return true;}
        if(state.showSpeedModal){state.setShowSpeedModal(false);return true;}
      }
      if (showControls) {
        progressFocused.current=false;
        setShowControls(false);
        return true;
      }
      router.back();
      return true;
    };

    const backHandler = BackHandler.addEventListener("hardwareBackPress", backAction);

    return () => {backHandler.remove();if(isNativeTV)TVEventControl.disableTVMenuKey();};
  }, [showControls, setShowControls, router,routeFocused]);

  useEffect(() => {
    let timeoutId: NodeJS.Timeout | null = null;

    if (isLoading) {
      const generation=playbackGeneration;
      timeoutId = setTimeout(() => {
        const state=usePlayerStore.getState();
        if(state.isLoading&&state.playbackGeneration===generation){
          state.failPlayback(generation,"播放超时，请重试");
          void videoRef.current?.unloadAsync().catch(()=>{});
        }
      },60000);
    }

    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [isLoading,playbackGeneration]);

  if (!detail && !playbackError) {
    return <VideoLoadingAnimation showProgressBar />;
  }

  const videoContent=(
    <>

        {/* 条件渲染Video组件：只有在有有效URL时才渲染 */}
        {playbackError ? <View style={dynamicStyles.loadingContainer}><StyledButton text={playbackError+" · 返回"} onPress={()=>router.back()} />{detail&&usePlayerStore.getState().playbackSources.length>1&&<StyledButton text="选择其他片源" onPress={()=>usePlayerStore.getState().setShowSourceModal(true)} />}<StyledButton text="重试" onPress={()=>{const state=usePlayerStore.getState();if(api.isLibreTV){if(state.playbackTarget)void state.retryPlayback();else router.back();}else if(source&&id&&title)void loadVideo({source,id,title,episodeIndex,position});}} /></View> : currentEpisode?.url ? (
          <TVFocusGate blocked={isNativeTV} style={dynamicStyles.videoPlayer}><Video key={JSON.stringify([playbackGeneration,currentEpisodeIndex,currentEpisode.url])} ref={videoRef} style={dynamicStyles.videoPlayer} {...videoProps} /></TVFocusGate>
        ) : (
          <LoadingContainer style={dynamicStyles.loadingContainer} currentEpisode={currentEpisode} />
        )}

        {!isNativeTV && showControls && deviceType === "tv" && (
          <PlayerControls showControls={showControls} setShowControls={setShowControls} />
        )}

        <SeekingBar />

        {/* 只在Video组件存在且正在加载时显示加载动画覆盖层 */}
        {currentEpisode?.url && isLoading && (
          <View style={dynamicStyles.loadingContainer}>
            <VideoLoadingAnimation showProgressBar />
          </View>
        )}

        {/* <NextEpisodeOverlay visible={showNextEpisodeOverlay} onCancel={() => setShowNextEpisodeOverlay(false)} /> */}
    </>
  );
  return (
    <ThemedView focusable={!isNativeTV} style={dynamicStyles.container}>
      <TVFocusGate blocked={modalOpen} style={StyleSheet.absoluteFillObject}>
      {isNativeTV
        ? <View style={dynamicStyles.videoContainer}>{videoContent}</View>
        : <TouchableOpacity style={dynamicStyles.videoContainer} activeOpacity={1} onPress={onScreenPress} disabled={deviceType!=="tv"&&showControls}>{videoContent}</TouchableOpacity>}
      {isNativeTV&&!showControls&&!modalOpen&&!playbackError&&<Pressable style={StyleSheet.absoluteFillObject} focusable hasTVPreferredFocus onPress={onScreenPress} accessibilityLabel="播放或暂停，显示控制栏" />}
      {isNativeTV&&showControls&&!playbackError&&<PlayerControls showControls={showControls} setShowControls={setShowControls} onProgressFocus={onProgressFocus}/>}
      </TVFocusGate>

      <EpisodeSelectionModal />
      <SourceSelectionModal />
      <SpeedSelectionModal />
    </ThemedView>
  );
}

import { StyledButton } from "@/components/StyledButton";
import { api } from "@/services/api";
import useAuthStore from "@/stores/authStore";
import { useSettingsStore } from "@/stores/settingsStore";
import React, { useEffect, useRef, useCallback, memo, useMemo } from "react";
import {
  StyleSheet,
  TouchableOpacity,
  BackHandler,
  AppState,
  AppStateStatus,
  View,
  Text,
  Pressable,
  TVEventControl,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { Video } from "expo-av";
import { useKeepAwake } from "expo-keep-awake";
import { ThemedView } from "@/components/ThemedView";
import { PlayerControls } from "@/components/PlayerControls";
import { EpisodeSelectionModal } from "@/components/EpisodeSelectionModal";
import { SourceSelectionModal } from "@/components/SourceSelectionModal";
import { SpeedSelectionModal } from "@/components/SpeedSelectionModal";
import { SeekingBar } from "@/components/SeekingBar";
import { NextEpisodeOverlay } from "@/components/NextEpisodeOverlay";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import useDetailStore from "@/stores/detailStore";
import { useTVRemoteHandler } from "@/hooks/useTVRemoteHandler";
import { TVFocusGate, isNativeTV } from "@/components/tv/TVFocusGate";
import { rankDirect } from "@/hooks/useDirectSamples";
import { sampleLabel, sourceSampleKey } from "@/services/directBenchmark";
import { freshSample } from "@/utils/tvSourcePolicy";
import usePlayerStore, { selectCurrentEpisode } from "@/stores/playerStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { useVideoHandlers } from "@/hooks/useVideoHandlers";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("PlayScreen");

const LoadingContainer = memo(
  ({
    style,
    currentEpisode,
    title,
    subtitle,
  }: {
    style: any;
    currentEpisode: { url: string; title: string } | undefined;
    title?: string;
    subtitle?: string;
  }) => {
    logger.info(
      `[PERF] Video component NOT rendered - waiting for valid URL. currentEpisode: ${!!currentEpisode}, url: ${
        currentEpisode?.url ? "exists" : "missing"
      }`
    );
    return (
      <View style={style}>
        <VideoLoadingAnimation showProgressBar title={title} subtitle={subtitle} />
      </View>
    );
  }
);

LoadingContainer.displayName = "LoadingContainer";

const createResponsiveStyles = (deviceType: string) => {
  const isMobile = deviceType === "mobile";
  const isTablet = deviceType === "tablet";
  const isTV = deviceType === "tv" || isNativeTV;

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: "#06080E",
      ...(isMobile || isTablet ? { paddingTop: 0 } : {}),
    },
    videoContainer: {
      ...StyleSheet.absoluteFillObject,
      ...(isMobile || isTablet ? { zIndex: 1 } : {}),
    },
    videoPlayer: {
      ...StyleSheet.absoluteFillObject,
    },
    loadingContainer: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: "rgba(6, 8, 14, 0.84)",
      justifyContent: "center",
      alignItems: "center",
      zIndex: 10,
    },
    errorCard: {
      width: "90%",
      maxWidth: isTV ? 760 : 420,
      backgroundColor: "rgba(18, 22, 32, 0.94)",
      borderRadius: isTV ? 26 : 18,
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.14)",
      paddingHorizontal: isTV ? 40 : 24,
      paddingVertical: isTV ? 36 : 24,
      alignItems: "center",
      gap: isTV ? 16 : 12,
    },
    errorTitle: {
      color: "#FFFFFF",
      fontSize: isTV ? 30 : 18,
      lineHeight: isTV ? 38 : 24,
      fontWeight: "800",
      textAlign: "center",
    },
    errorMeta: {
      color: "#94A3B8",
      fontSize: isTV ? 19 : 13,
      lineHeight: isTV ? 25 : 18,
      fontWeight: "600",
      textAlign: "center",
    },
    errorReason: {
      color: "#FCA5A5",
      fontSize: isTV ? 21 : 14,
      lineHeight: isTV ? 28 : 20,
      fontWeight: "600",
      textAlign: "center",
      marginBottom: isTV ? 6 : 2,
    },
    errorActions: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: isTV ? 14 : 10,
      marginTop: 4,
    },
  });
};

export default function PlayScreen() {
  const videoRef = useRef<Video>(null);
  const router = useRouter();
  const routeFocused = useIsFocused();
  useKeepAwake();

  const { deviceType } = useResponsiveLayout();

  const {
    episodeIndex: episodeIndexStr,
    position: positionStr,
    source: sourceStr,
    id: videoId,
    title: videoTitle,
    playbackToken,
  } = useLocalSearchParams<{
    episodeIndex: string;
    position?: string;
    source?: string;
    id?: string;
    title?: string;
    playbackToken?: string;
  }>();
  const episodeIndex = parseInt(episodeIndexStr || "0", 10);
  const position = positionStr ? parseInt(positionStr, 10) : undefined;

  const routeDetail = useDetailStore((s) => s.detail);
  const detail = usePlayerStore((s) => s.playbackDetail);
  const playbackSources = usePlayerStore((s) => s.playbackSources);
  const playbackSamples = usePlayerStore((s) => s.playbackSamples);
  const playbackError = usePlayerStore((s) => s.playbackError);
  const playbackGeneration = usePlayerStore((s) => s.playbackGeneration),
    currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex);
  const base = useSettingsStore((s) => s.apiBaseUrl),
    signedIn = useAuthStore((s) => s.isLoggedIn);
  const sessionKey = api.sessionScopeKey;
  const source = sourceStr || (!api.isLibreTV ? routeDetail?.source : undefined);
  const id = videoId || (!api.isLibreTV ? routeDetail?.id.toString() : undefined);
  const title = videoTitle || (!api.isLibreTV ? routeDetail?.title : undefined);
  const isLoading = usePlayerStore((s) => s.isLoading),
    showControls = usePlayerStore((s) => s.showControls),
    initialPosition = usePlayerStore((s) => s.initialPosition),
    introEndTime = usePlayerStore((s) => s.introEndTime),
    playbackRate = usePlayerStore((s) => s.playbackRate);
  const setVideoRef = usePlayerStore((s) => s.setVideoRef),
    handlePlaybackStatusUpdate = usePlayerStore((s) => s.handlePlaybackStatusUpdate),
    setShowControls = usePlayerStore((s) => s.setShowControls),
    reset = usePlayerStore((s) => s.reset),
    loadVideo = usePlayerStore((s) => s.loadVideo);
  const currentEpisode = usePlayerStore(selectCurrentEpisode);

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

  const progressFocused = useRef(false);
  const modalOpen = usePlayerStore((s) => s.showEpisodeModal || s.showSourceModal || s.showSpeedModal);
  const tvRemoteHandler = useTVRemoteHandler(progressFocused, routeFocused);
  const onProgressFocus = useCallback((focused: boolean) => {
    progressFocused.current = focused;
  }, []);

  const dynamicStyles = useMemo(() => createResponsiveStyles(deviceType), [deviceType]);

  const activeEpIdx = Math.max(0, currentEpisodeIndex >= 0 ? currentEpisodeIndex : episodeIndex);
  const bestBackupSource = useMemo(() => {
    if (!playbackSources.length) return undefined;
    const candidates = playbackSources.filter(
      (item) =>
        item.episodes[activeEpIdx] &&
        (!detail || item.source !== detail.source || String(item.id) !== String(detail.id))
    );
    if (!candidates.length) return undefined;
    const ranked = api.isLibreTV ? rankDirect(candidates, playbackSamples, activeEpIdx) : candidates;
    return ranked[0];
  }, [playbackSources, playbackSamples, detail, activeEpIdx]);

  const loadingSubtitle = useMemo(() => {
    const epLabel = currentEpisode?.title || (activeEpIdx >= 0 ? `第 ${activeEpIdx + 1} 集` : undefined);
    const srcLabel = detail?.source_name ? `正在连接 ${detail.source_name}` : "正在解析高清片源";
    return [epLabel, srcLabel].filter(Boolean).join(" · ");
  }, [currentEpisode?.title, activeEpIdx, detail?.source_name]);

  useEffect(() => {
    setVideoRef(videoRef);
    if (source && id && title) {
      void loadVideo({ source, id, episodeIndex, position, title, playbackToken });
    }
    return () => {
      reset();
    };
  }, [episodeIndex, source, position, setVideoRef, reset, loadVideo, id, title, playbackToken]);

  const onScreenPress = useCallback(() => {
    if (deviceType === "tv") {
      tvRemoteHandler.onScreenPress();
    } else {
      setShowControls(!showControls);
    }
  }, [deviceType, tvRemoteHandler, setShowControls, showControls]);

  useEffect(() => {
    const state = usePlayerStore.getState();
    if ((state.playbackScope && !state.isPlaybackScopeCurrent()) || (api.isLibreTV && !signedIn)) {
      void videoRef.current?.unloadAsync().catch(() => {});
      reset();
      router.back();
    }
  }, [base, signedIn, sessionKey, reset, router]);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === "background" || nextAppState === "inactive") {
        usePlayerStore.getState()._savePlayRecord({}, { immediate: true });
        void videoRef.current?.pauseAsync().catch(() => {});
      }
    };

    const subscription = AppState.addEventListener("change", handleAppStateChange);
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!routeFocused) return;
    if (isNativeTV) TVEventControl.enableTVMenuKey();
    const backAction = () => {
      if (isNativeTV && useAuthStore.getState().isLoginModalVisible) return true;
      if (isNativeTV) {
        const state = usePlayerStore.getState();
        if (state.showEpisodeModal) {
          state.setShowEpisodeModal(false);
          return true;
        }
        if (state.showSourceModal) {
          state.setShowSourceModal(false);
          return true;
        }
        if (state.showSpeedModal) {
          state.setShowSpeedModal(false);
          return true;
        }
      }
      if (showControls) {
        progressFocused.current = false;
        setShowControls(false);
        return true;
      }
      router.back();
      return true;
    };

    const backHandler = BackHandler.addEventListener("hardwareBackPress", backAction);
    return () => {
      backHandler.remove();
      if (isNativeTV) TVEventControl.disableTVMenuKey();
    };
  }, [showControls, setShowControls, router, routeFocused]);

  useEffect(() => {
    let timeoutId: NodeJS.Timeout | null = null;
    if (isLoading) {
      const generation = playbackGeneration;
      timeoutId = setTimeout(() => {
        const state = usePlayerStore.getState();
        if (state.isLoading && state.playbackGeneration === generation) {
          state.failPlayback(generation, "播放连接超时，建议切换备选线路");
          void videoRef.current?.unloadAsync().catch(() => {});
        }
      }, 60000);
    }
    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [isLoading, playbackGeneration]);

  if (!detail && !playbackError) {
    return <VideoLoadingAnimation showProgressBar title={title} subtitle="正在匹配最佳播放线路…" />;
  }

  const backupSample = bestBackupSource ? playbackSamples[sourceSampleKey(bestBackupSource, activeEpIdx)] : undefined;
  const backupSpeedHint =
    backupSample && freshSample(backupSample) && backupSample.status === "ok" && backupSample.speedMBps
      ? ` (${sampleLabel(backupSample)})`
      : "";

  const videoContent = (
    <>
      {playbackError ? (
        <View style={dynamicStyles.loadingContainer}>
          <View style={dynamicStyles.errorCard}>
            <Text numberOfLines={2} style={dynamicStyles.errorTitle}>
              {detail?.title || title || "播放受阻"}
            </Text>
            {detail ? (
              <Text numberOfLines={1} style={dynamicStyles.errorMeta}>
                第 {activeEpIdx + 1} 集 · 当前线路：{detail.source_name}
              </Text>
            ) : null}
            <Text style={dynamicStyles.errorReason}>{playbackError}</Text>

            <View style={dynamicStyles.errorActions}>
              {bestBackupSource ? (
                <StyledButton
                  variant="primary"
                  hasTVPreferredFocus
                  text={`▶ 切至 ${bestBackupSource.source_name}${backupSpeedHint}`}
                  onPress={() => void usePlayerStore.getState().switchPlaybackSource(bestBackupSource)}
                />
              ) : null}
              {detail && playbackSources.length > 1 ? (
                <StyledButton
                  text={`全部线路 (${playbackSources.length})`}
                  onPress={() => usePlayerStore.getState().setShowSourceModal(true)}
                />
              ) : null}
              <StyledButton
                hasTVPreferredFocus={!bestBackupSource}
                text="重试当前源"
                onPress={() => {
                  const state = usePlayerStore.getState();
                  if (api.isLibreTV) {
                    if (state.playbackTarget) void state.retryPlayback();
                    else router.back();
                  } else if (source && id && title) {
                    void loadVideo({ source, id, title, episodeIndex, position });
                  }
                }}
              />
              <StyledButton text="‹ 返回详情" variant="ghost" onPress={() => router.back()} />
            </View>
          </View>
        </View>
      ) : currentEpisode?.url ? (
        <TVFocusGate blocked={isNativeTV} style={dynamicStyles.videoPlayer}>
          <Video
            key={JSON.stringify([playbackGeneration, currentEpisodeIndex, currentEpisode.url])}
            ref={videoRef}
            style={dynamicStyles.videoPlayer}
            {...videoProps}
          />
        </TVFocusGate>
      ) : (
        <LoadingContainer
          style={dynamicStyles.loadingContainer}
          currentEpisode={currentEpisode}
          title={detail?.title || title}
          subtitle={loadingSubtitle}
        />
      )}

      {!isNativeTV && showControls && deviceType === "tv" && (
        <PlayerControls showControls={showControls} setShowControls={setShowControls} />
      )}

      <SeekingBar />

      {currentEpisode?.url && isLoading && !playbackError && (
        <View style={dynamicStyles.loadingContainer}>
          <VideoLoadingAnimation showProgressBar title={detail?.title || title} subtitle={loadingSubtitle} />
        </View>
      )}

      {!playbackError && <NextEpisodeOverlay />}
    </>
  );

  return (
    <ThemedView focusable={!isNativeTV} style={dynamicStyles.container}>
      <TVFocusGate blocked={modalOpen} style={StyleSheet.absoluteFillObject}>
        {isNativeTV ? (
          <View style={dynamicStyles.videoContainer}>{videoContent}</View>
        ) : (
          <TouchableOpacity
            style={dynamicStyles.videoContainer}
            activeOpacity={1}
            onPress={onScreenPress}
            disabled={deviceType !== "tv" && showControls}
          >
            {videoContent}
          </TouchableOpacity>
        )}
        {isNativeTV && !showControls && !modalOpen && !playbackError && (
          <Pressable
            style={StyleSheet.absoluteFillObject}
            focusable
            hasTVPreferredFocus
            onPress={onScreenPress}
            accessibilityLabel="播放或暂停，显示控制栏"
          />
        )}
        {isNativeTV && showControls && !playbackError && (
          <PlayerControls showControls={showControls} setShowControls={setShowControls} onProgressFocus={onProgressFocus} />
        )}
      </TVFocusGate>

      <EpisodeSelectionModal />
      <SourceSelectionModal />
      <SpeedSelectionModal />
    </ThemedView>
  );
}

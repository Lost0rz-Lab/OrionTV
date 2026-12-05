import React, { useRef, useState, useEffect } from "react";
import { View, StyleSheet, Text } from "react-native";
import { Video, ResizeMode, AVPlaybackStatus } from "expo-av";
import { useKeepAwake } from "expo-keep-awake";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import { StyledButton } from "@/components/StyledButton";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";

interface LivePlayerProps {
  streamUrl: string | null;
  channelTitle?: string | null;
  onPlaybackStatusUpdate: (status: AVPlaybackStatus) => void;
  onOpenChannelList?: () => void;
  onBack?: () => void;
}

const PLAYBACK_TIMEOUT = 15000;

export default function LivePlayer({
  streamUrl,
  channelTitle,
  onPlaybackStatusUpdate,
  onOpenChannelList,
  onBack,
}: LivePlayerProps) {
  const video = useRef<Video>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isTimeout, setIsTimeout] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  useKeepAwake();

  useEffect(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    if (streamUrl) {
      setIsLoading(true);
      setIsTimeout(false);
      timeoutRef.current = setTimeout(() => {
        setIsTimeout(true);
        setIsLoading(false);
      }, PLAYBACK_TIMEOUT);
    } else {
      setIsLoading(false);
      setIsTimeout(false);
    }

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [streamUrl, retryNonce]);

  const handlePlaybackStatusUpdate = (status: AVPlaybackStatus) => {
    if (status.isLoaded) {
      if (status.isPlaying) {
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        setIsLoading(false);
        setIsTimeout(false);
      } else if (status.isBuffering) {
        setIsLoading(true);
      }
    } else if (status.error) {
      setIsLoading(false);
      setIsTimeout(true);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    }
    onPlaybackStatusUpdate(status);
  };

  if (!streamUrl) {
    return (
      <View style={styles.container}>
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>尚未配置可用直播频道</Text>
          <Text style={styles.stateSubtitle}>请按遥控器向下键选择频道，或在设置中配置 M3U 直播源地址</Text>
          <View style={styles.stateActions}>
            {onOpenChannelList && <StyledButton variant="primary" hasTVPreferredFocus text="打开频道列表" onPress={onOpenChannelList} />}
            {onBack && <StyledButton text="‹ 返回" onPress={onBack} />}
          </View>
        </View>
      </View>
    );
  }

  if (isTimeout) {
    return (
      <View style={styles.container}>
        <View style={styles.stateCard}>
          <Text style={styles.stateTitle}>{channelTitle || "直播频道连接超时"}</Text>
          <Text style={styles.stateSubtitle}>当前直播流响应超时或暂时离线，可尝试重新连接或切换其他频道</Text>
          <View style={styles.stateActions}>
            {onOpenChannelList && <StyledButton variant="primary" hasTVPreferredFocus text="切换其他频道" onPress={onOpenChannelList} />}
            <StyledButton hasTVPreferredFocus={!onOpenChannelList} text="重新连接" onPress={() => setRetryNonce((v) => v + 1)} />
            {onBack && <StyledButton variant="ghost" text="‹ 返回" onPress={onBack} />}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Video
        key={`${streamUrl}-${retryNonce}`}
        ref={video}
        style={styles.video}
        source={{ uri: streamUrl }}
        resizeMode={ResizeMode.CONTAIN}
        shouldPlay
        onPlaybackStatusUpdate={handlePlaybackStatusUpdate}
        onError={() => {
          setIsTimeout(true);
          setIsLoading(false);
        }}
      />
      {isLoading && (
        <View style={styles.loadingOverlay}>
          <VideoLoadingAnimation showProgressBar title={channelTitle || "电视直播"} subtitle="正在连接直播信号…" />
        </View>
      )}
      {channelTitle && !isLoading && !isTimeout && (
        <View pointerEvents="none" style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.liveLabel}>LIVE</Text>
          <Text numberOfLines={1} style={styles.title}>
            {channelTitle}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#06080E",
  },
  video: {
    flex: 1,
    alignSelf: "stretch",
  },
  liveBadge: {
    position: "absolute",
    top: isNativeTV ? 42 : 20,
    left: isNativeTV ? 56 : 20,
    flexDirection: "row",
    alignItems: "center",
    gap: isNativeTV ? 12 : 8,
    backgroundColor: "rgba(16, 20, 30, 0.86)",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: isNativeTV ? 22 : 14,
    paddingVertical: isNativeTV ? 11 : 7,
    maxWidth: "70%",
  },
  liveDot: {
    width: isNativeTV ? 10 : 8,
    height: isNativeTV ? 10 : 8,
    borderRadius: 999,
    backgroundColor: "#34D399",
  },
  liveLabel: {
    color: "#6EE7B7",
    fontSize: isNativeTV ? 16 : 12,
    lineHeight: isNativeTV ? 20 : 16,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  title: {
    color: "#FFFFFF",
    fontSize: isNativeTV ? 23 : 16,
    lineHeight: isNativeTV ? 29 : 22,
    fontWeight: "700",
    flexShrink: 1,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
  stateCard: {
    width: "88%",
    maxWidth: isNativeTV ? 720 : 400,
    backgroundColor: "rgba(18, 22, 32, 0.92)",
    borderRadius: isNativeTV ? 26 : 18,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    paddingHorizontal: isNativeTV ? 40 : 24,
    paddingVertical: isNativeTV ? 36 : 24,
    alignItems: "center",
    gap: isNativeTV ? 14 : 10,
  },
  stateTitle: {
    color: "#FFFFFF",
    fontSize: isNativeTV ? 30 : 18,
    lineHeight: isNativeTV ? 38 : 24,
    fontWeight: "800",
    textAlign: "center",
  },
  stateSubtitle: {
    color: "#94A3B8",
    fontSize: isNativeTV ? 20 : 14,
    lineHeight: isNativeTV ? 28 : 20,
    textAlign: "center",
    marginBottom: 6,
  },
  stateActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 14,
  },
});

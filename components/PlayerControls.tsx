import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import { View, Text, StyleSheet, Pressable, TVFocusGuideView } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Pause, Play, SkipForward, List, Tv, ArrowDownToDot, ArrowUpFromDot, Gauge } from "lucide-react-native";
import { ThemedText } from "@/components/ThemedText";
import { MediaButton } from "@/components/MediaButton";

import usePlayerStore from "@/stores/playerStore";

interface PlayerControlsProps {
  showControls: boolean;
  setShowControls: (show: boolean) => void;
  onProgressFocus?: (focused: boolean) => void;
}

const FocusContainer = isNativeTV ? TVFocusGuideView : View;

function formatTime(milliseconds: number) {
  if (!milliseconds || milliseconds < 0) return "00:00";
  const totalSeconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  }
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

interface PlayerScrubberProps {
  scrubberFocused: boolean;
  progressFocusProps: Record<string, any>;
}

const PlayerScrubber = memo(({ scrubberFocused, progressFocusProps }: PlayerScrubberProps) => {
  const status = usePlayerStore((s) => s.status);
  const isSeeking = usePlayerStore((s) => s.isSeeking);
  const seekPosition = usePlayerStore((s) => s.seekPosition);
  const progressPosition = usePlayerStore((s) => s.progressPosition);

  const ratio = Math.max(0, Math.min(1, isSeeking ? seekPosition : progressPosition));
  const durationMs = status?.isLoaded ? status.durationMillis || 0 : 0;
  const currentMs = status?.isLoaded ? (isSeeking ? Math.round(ratio * durationMs) : status.positionMillis) : 0;
  const remainingMs = Math.max(0, durationMs - currentMs);

  return (
    <>
      <View style={styles.scrubberRow}>
        <Text style={[styles.timeText, isNativeTV && styles.tvTimeText]}>{formatTime(currentMs)}</Text>

        <FocusContainer
          style={[styles.progressBarContainer, isNativeTV && styles.tvProgress, scrubberFocused && styles.tvProgressWrapFocused]}
          {...(isNativeTV ? { autoFocus: true, trapFocusLeft: true, trapFocusRight: true } : {})}
        >
          <View style={[styles.progressBarBackground, scrubberFocused && styles.progressBarBackgroundFocused]} />
          <View
            style={[
              styles.progressBarFilled,
              scrubberFocused && styles.progressBarFilledFocused,
              { width: `${ratio * 100}%` },
            ]}
          />
          {isNativeTV && (
            <View
              pointerEvents="none"
              style={[
                styles.playheadKnob,
                scrubberFocused && styles.playheadKnobFocused,
                { left: `${ratio * 100}%` },
              ]}
            />
          )}
          <Pressable
            {...progressFocusProps}
            accessibilityLabel="播放进度，左右键调整"
            style={styles.progressBarTouchable}
          />
        </FocusContainer>

        <Text style={[styles.timeText, styles.timeTextRight, isNativeTV && styles.tvTimeText]}>
          {durationMs > 0 ? `-${formatTime(remainingMs)} / ${formatTime(durationMs)}` : "00:00"}
        </Text>
      </View>

      {!isNativeTV && (
        <ThemedText style={{ color: "white", marginTop: 4 }}>
          {status?.isLoaded ? `${formatTime(currentMs)} / ${formatTime(durationMs)}` : "00:00 / 00:00"}
        </ThemedText>
      )}
    </>
  );
});
PlayerScrubber.displayName = "PlayerScrubber";

export const PlayerControls: React.FC<PlayerControlsProps> = ({ showControls, onProgressFocus }) => {
  const modalOpen = usePlayerStore((s) => s.showEpisodeModal || s.showSourceModal || s.showSpeedModal);
  const [preferred, setPreferred] = useState<string | null>("play");
  const [scrubberFocused, setScrubberFocused] = useState(false);
  const lastFocused = useRef("play"),
    wasModal = useRef(false),
    modalReturn = useRef("play");

  useEffect(() => {
    if (!wasModal.current && modalOpen) {
      modalReturn.current = lastFocused.current;
      setPreferred(null);
    }
    if (wasModal.current && !modalOpen) setPreferred(modalReturn.current);
    if (modalOpen) {
      setScrubberFocused(false);
      onProgressFocus?.(false);
    }
    wasModal.current = modalOpen;
  }, [modalOpen, onProgressFocus]);

  useEffect(
    () => () => {
      setScrubberFocused(false);
      onProgressFocus?.(false);
    },
    [onProgressFocus]
  );

  const focusProps = (key: string) =>
    isNativeTV
      ? {
          focusable: true,
          hasTVPreferredFocus: preferred === key && !modalOpen,
          onFocus: () => {
            if (modalOpen) return;
            lastFocused.current = key;
            setPreferred(null);
            if (key === "progress") setScrubberFocused(true);
            onProgressFocus?.(key === "progress");
          },
          onBlur: () => {
            if (key === "progress") {
              setScrubberFocused(false);
              onProgressFocus?.(false);
            }
          },
        }
      : {};

  const currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex);
  const episodes = usePlayerStore((s) => s.episodes);
  const isPlaying = usePlayerStore((s) => Boolean(s.status?.isLoaded && s.status.isPlaying));
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const playEpisode = usePlayerStore((s) => s.playEpisode);
  const setShowEpisodeModal = usePlayerStore((s) => s.setShowEpisodeModal);
  const setShowSourceModal = usePlayerStore((s) => s.setShowSourceModal);
  const setShowSpeedModal = usePlayerStore((s) => s.setShowSpeedModal);
  const setIntroEndTime = usePlayerStore((s) => s.setIntroEndTime);
  const setOutroStartTime = usePlayerStore((s) => s.setOutroStartTime);
  const introEndTime = usePlayerStore((s) => s.introEndTime);
  const outroStartTime = usePlayerStore((s) => s.outroStartTime);
  const detail = usePlayerStore((s) => s.playbackDetail);

  const videoTitle = detail?.title || "";
  const currentEpisode = episodes[currentEpisodeIndex];
  const currentEpisodeTitle = currentEpisode?.title;
  const currentSourceName = detail?.source_name;
  const hasNextEpisode = currentEpisodeIndex < (episodes.length || 0) - 1;

  const onPlayNextEpisode = useCallback(() => {
    if (hasNextEpisode) {
      playEpisode(currentEpisodeIndex + 1);
    }
  }, [hasNextEpisode, playEpisode, currentEpisodeIndex]);

  const openEpisodes = useCallback(() => setShowEpisodeModal(true), [setShowEpisodeModal]);
  const openSources = useCallback(() => setShowSourceModal(true), [setShowSourceModal]);
  const openSpeed = useCallback(() => setShowSpeedModal(true), [setShowSpeedModal]);

  return (
    <FocusContainer
      style={[styles.controlsOverlay, isNativeTV && styles.tvOverlay]}
      {...(isNativeTV ? { autoFocus: true, trapFocusUp: true, trapFocusDown: true, trapFocusLeft: true, trapFocusRight: true } : {})}
    >
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(6, 8, 14, 0.86)", "rgba(6, 8, 14, 0.36)", "rgba(6, 8, 14, 0)"]}
        locations={[0, 0.55, 1]}
        style={styles.topGradient}
      />
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(6, 8, 14, 0)", "rgba(6, 8, 14, 0.72)", "rgba(6, 8, 14, 0.94)"]}
        locations={[0, 0.45, 1]}
        style={styles.bottomGradient}
      />

      <View style={styles.topControls}>
        <View style={styles.titleRow}>
          <Text numberOfLines={1} style={[styles.controlTitle, isNativeTV && styles.tvTitle]}>
            {videoTitle}
          </Text>
          {currentEpisodeTitle ? (
            <View style={styles.episodePill}>
              <Text style={styles.episodePillText}>{currentEpisodeTitle}</Text>
            </View>
          ) : null}
        </View>
        {currentSourceName ? (
          <View style={styles.sourceBadge}>
            <Text style={styles.sourceBadgeText}>{currentSourceName}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.bottomControlsContainer}>
        <PlayerScrubber scrubberFocused={scrubberFocused} progressFocusProps={focusProps("progress")} />

        <FocusContainer
          style={[styles.bottomControls, isNativeTV && styles.tvDock]}
          {...(isNativeTV ? { autoFocus: true, trapFocusLeft: true, trapFocusRight: true } : {})}
        >
          <MediaButton
            hasTVPreferredFocus={!isNativeTV && showControls}
            {...focusProps("play")}
            label={isPlaying ? "暂停" : "播放"}
            onPress={togglePlayPause}
          >
            {isPlaying ? <Pause color="white" size={24} /> : <Play color="white" size={24} />}
          </MediaButton>

          <MediaButton {...focusProps("next")} label="下一集" onPress={onPlayNextEpisode} disabled={!hasNextEpisode}>
            <SkipForward color={hasNextEpisode ? "white" : "#666"} size={24} />
          </MediaButton>

          <MediaButton {...focusProps("episodes")} label="选集" onPress={openEpisodes}>
            <List color="white" size={24} />
          </MediaButton>

          <MediaButton {...focusProps("source")} label="换源" onPress={openSources}>
            <Tv color="white" size={24} />
          </MediaButton>

          <MediaButton
            {...focusProps("speed")}
            label="倍速"
            onPress={openSpeed}
            timeLabel={playbackRate !== 1.0 ? `${playbackRate}x` : "1.0x"}
          >
            <Gauge color="white" size={24} />
          </MediaButton>

          <MediaButton
            {...focusProps("intro")}
            label="片头"
            onPress={setIntroEndTime}
            timeLabel={introEndTime ? formatTime(introEndTime) : undefined}
          >
            <ArrowDownToDot color="white" size={24} />
          </MediaButton>

          <MediaButton
            {...focusProps("outro")}
            label="片尾"
            onPress={setOutroStartTime}
            timeLabel={outroStartTime ? formatTime(outroStartTime) : undefined}
          >
            <ArrowUpFromDot color="white" size={24} />
          </MediaButton>
        </FocusContainer>
      </View>
    </FocusContainer>
  );
};

const styles = StyleSheet.create({
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: isNativeTV ? "transparent" : "rgba(0, 0, 0, 0.35)",
    justifyContent: "space-between",
    padding: 20,
  },
  tvOverlay: {
    paddingHorizontal: 64,
    paddingTop: 44,
    paddingBottom: 42,
    zIndex: 20,
  },
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: isNativeTV ? 180 : 110,
  },
  bottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: isNativeTV ? 300 : 180,
  },
  topControls: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    zIndex: 5,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    flex: 1,
    marginRight: 20,
  },
  controlTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "700",
    flexShrink: 1,
  },
  tvTitle: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: "800",
  },
  episodePill: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  episodePillText: {
    color: "#F8FAFC",
    fontSize: isNativeTV ? 19 : 13,
    lineHeight: isNativeTV ? 24 : 18,
    fontWeight: "700",
  },
  sourceBadge: {
    backgroundColor: "rgba(20, 24, 34, 0.80)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  sourceBadgeText: {
    color: "#E2E8F0",
    fontSize: isNativeTV ? 19 : 13,
    lineHeight: isNativeTV ? 24 : 18,
    fontWeight: "600",
  },
  bottomControlsContainer: {
    width: "100%",
    alignItems: "center",
    gap: isNativeTV ? 20 : 10,
    zIndex: 5,
  },
  scrubberRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
  },
  timeText: {
    color: "#E2E8F0",
    fontSize: 13,
    fontWeight: "600",
    minWidth: 56,
  },
  timeTextRight: {
    textAlign: "right",
    minWidth: isNativeTV ? 176 : 86,
  },
  tvTimeText: {
    fontSize: 21,
    lineHeight: 26,
    color: "#F1F5F9",
    fontVariant: ["tabular-nums"],
  },
  progressBarContainer: {
    flex: 1,
    height: 10,
    justifyContent: "center",
    position: "relative",
  },
  tvProgress: {
    height: 36,
    paddingHorizontal: 2,
    borderRadius: 999,
  },
  tvProgressWrapFocused: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  progressBarBackground: {
    position: "absolute",
    left: 0,
    right: 0,
    height: isNativeTV ? 8 : 6,
    backgroundColor: "rgba(255, 255, 255, 0.26)",
    borderRadius: 999,
  },
  progressBarBackgroundFocused: {
    height: 14,
    backgroundColor: "rgba(255, 255, 255, 0.34)",
  },
  progressBarFilled: {
    position: "absolute",
    left: 0,
    height: isNativeTV ? 8 : 6,
    backgroundColor: "#60A5FA",
    borderRadius: 999,
  },
  progressBarFilledFocused: {
    height: 14,
    backgroundColor: "#FFFFFF",
  },
  playheadKnob: {
    position: "absolute",
    width: 16,
    height: 16,
    marginLeft: -8,
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
  },
  playheadKnobFocused: {
    width: 24,
    height: 24,
    marginLeft: -12,
    borderRadius: 12,
    shadowColor: "#FFFFFF",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 10,
  },
  progressBarTouchable: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -10,
    bottom: -10,
    zIndex: 10,
  },
  bottomControls: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  tvDock: {
    flexWrap: "nowrap",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(18, 22, 32, 0.86)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
});

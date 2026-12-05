import React from "react";
import { View, StyleSheet, Text } from "react-native";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import usePlayerStore from "@/stores/playerStore";

const formatTime = (milliseconds: number) => {
  if (isNaN(milliseconds) || milliseconds < 0) {
    return "00:00";
  }
  const totalSeconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  }
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
};

export const SeekingBar = () => {
  const isSeeking = usePlayerStore((s) => s.isSeeking),
    showControls = usePlayerStore((s) => s.showControls),
    seekPosition = usePlayerStore((s) => (s.isSeeking ? s.seekPosition : 0)),
    seekDeltaMillis = usePlayerStore((s) => (s.isSeeking ? s.seekDeltaMillis : 0)),
    status = usePlayerStore((s) => (s.isSeeking ? s.status : null));

  // When PlayerControls is visible, its inline glowing scrubber already previews seekPosition.
  if (!isSeeking || showControls || !status?.isLoaded) {
    return null;
  }

  const durationMillis = status.durationMillis || 0;
  const clampedRatio = Math.max(0, Math.min(1, seekPosition));
  const currentPositionMillis = clampedRatio * durationMillis;
  const remainingMillis = Math.max(0, durationMillis - currentPositionMillis);
  const deltaSeconds = Math.round(seekDeltaMillis / 1000);
  const deltaLabel = deltaSeconds !== 0 ? `${deltaSeconds > 0 ? "+" : ""}${deltaSeconds}s` : null;

  return (
    <View pointerEvents="none" style={styles.seekingOverlay}>
      <View style={styles.capsuleCard}>
        <View style={styles.timeRow}>
          <View style={styles.leftCluster}>
            <Text style={styles.currentText}>{formatTime(currentPositionMillis)}</Text>
            {deltaLabel ? (
              <View style={styles.deltaBadge}>
                <Text style={styles.deltaText}>{deltaLabel}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.remainingText}>
            {durationMillis > 0 ? `-${formatTime(remainingMillis)} / ${formatTime(durationMillis)}` : "00:00"}
          </Text>
        </View>

        <View style={styles.trackBackground}>
          <View style={[styles.trackFilled, { width: `${clampedRatio * 100}%` }]} />
          <View style={[styles.knob, { left: `${clampedRatio * 100}%` }]} />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  seekingOverlay: {
    position: "absolute",
    bottom: isNativeTV ? 52 : 36,
    left: isNativeTV ? 88 : 24,
    right: isNativeTV ? 88 : 24,
    alignItems: "center",
    zIndex: 18,
  },
  capsuleCard: {
    width: "100%",
    maxWidth: isNativeTV ? 1160 : 680,
    backgroundColor: "rgba(16, 20, 30, 0.88)",
    borderRadius: isNativeTV ? 24 : 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: isNativeTV ? 28 : 16,
    paddingVertical: isNativeTV ? 18 : 12,
    gap: isNativeTV ? 14 : 8,
  },
  timeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  leftCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  currentText: {
    color: "#FFFFFF",
    fontSize: isNativeTV ? 24 : 15,
    lineHeight: isNativeTV ? 30 : 20,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  deltaBadge: {
    backgroundColor: "rgba(96, 165, 250, 0.22)",
    borderWidth: 1,
    borderColor: "rgba(96, 165, 250, 0.45)",
    borderRadius: 999,
    paddingHorizontal: isNativeTV ? 12 : 8,
    paddingVertical: 2,
  },
  deltaText: {
    color: "#93C5FD",
    fontSize: isNativeTV ? 17 : 12,
    lineHeight: isNativeTV ? 22 : 16,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  remainingText: {
    color: "#CBD5E1",
    fontSize: isNativeTV ? 20 : 13,
    lineHeight: isNativeTV ? 26 : 18,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  trackBackground: {
    width: "100%",
    height: isNativeTV ? 10 : 6,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    borderRadius: 999,
    justifyContent: "center",
    position: "relative",
  },
  trackFilled: {
    position: "absolute",
    left: 0,
    height: "100%",
    backgroundColor: "#60A5FA",
    borderRadius: 999,
  },
  knob: {
    position: "absolute",
    width: isNativeTV ? 18 : 12,
    height: isNativeTV ? 18 : 12,
    marginLeft: isNativeTV ? -9 : -6,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
  },
});

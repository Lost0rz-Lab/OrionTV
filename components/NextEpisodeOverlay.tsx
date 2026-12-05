import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import usePlayerStore from "@/stores/playerStore";

interface NextEpisodeOverlayProps {
  visible?: boolean;
  onCancel?: () => void;
}

export const NextEpisodeOverlay: React.FC<NextEpisodeOverlayProps> = ({ visible }) => {
  const storeVisible = usePlayerStore((s) => s.showNextEpisodeOverlay);
  const showControls = usePlayerStore((s) => s.showControls);
  const modalOpen = usePlayerStore((s) => s.showEpisodeModal || s.showSourceModal || s.showSpeedModal);
  const currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex);
  const episodes = usePlayerStore((s) => s.episodes);

  const isShown = (visible ?? storeVisible) && !showControls && !modalOpen;
  const nextEpisode = episodes[currentEpisodeIndex + 1];

  if (!isShown || !nextEpisode) {
    return null;
  }

  return (
    <View pointerEvents="none" style={styles.overlayWrap}>
      <View style={styles.pillCard}>
        <View style={styles.dot} />
        <View style={styles.textGroup}>
          <Text style={styles.kicker}>即将自动连播</Text>
          <Text numberOfLines={1} style={styles.nextTitle}>
            {nextEpisode.title || `第 ${currentEpisodeIndex + 2} 集`}
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayWrap: {
    position: "absolute",
    right: isNativeTV ? 56 : 20,
    bottom: isNativeTV ? 48 : 24,
    zIndex: 15,
  },
  pillCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: isNativeTV ? 14 : 10,
    backgroundColor: "rgba(16, 20, 30, 0.88)",
    borderRadius: isNativeTV ? 20 : 14,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: isNativeTV ? 22 : 14,
    paddingVertical: isNativeTV ? 14 : 10,
  },
  dot: {
    width: isNativeTV ? 10 : 8,
    height: isNativeTV ? 10 : 8,
    borderRadius: 999,
    backgroundColor: "#60A5FA",
  },
  textGroup: {
    gap: 2,
  },
  kicker: {
    color: "#94A3B8",
    fontSize: isNativeTV ? 15 : 11,
    lineHeight: isNativeTV ? 20 : 14,
    fontWeight: "600",
  },
  nextTitle: {
    color: "#FFFFFF",
    fontSize: isNativeTV ? 20 : 14,
    lineHeight: isNativeTV ? 26 : 18,
    fontWeight: "700",
  },
});

import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import { TVPlayerModal } from "./tv/TVPlayerModal";
import { isNativeTV } from "./tv/TVFocusGate";
import usePlayerStore from "@/stores/playerStore";

interface SpeedOption {
  rate: number;
  label: string;
}

const SPEED_OPTIONS: SpeedOption[] = [
  { rate: 0.5, label: "0.5x" },
  { rate: 0.75, label: "0.75x" },
  { rate: 1.0, label: "1.0x 正常" },
  { rate: 1.25, label: "1.25x" },
  { rate: 1.5, label: "1.5x" },
  { rate: 1.75, label: "1.75x" },
  { rate: 2.0, label: "2.0x" },
];

export const SpeedSelectionModal: React.FC = () => {
  const showSpeedModal = usePlayerStore((s) => s.showSpeedModal),
    setShowSpeedModal = usePlayerStore((s) => s.setShowSpeedModal),
    playbackRate = usePlayerStore((s) => s.playbackRate),
    setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);

  const onSelectSpeed = (rate: number) => {
    setPlaybackRate(rate);
    setShowSpeedModal(false);
  };

  const onClose = () => {
    setShowSpeedModal(false);
  };

  const [initialFocus, setInitialFocus] = useState(true);
  useEffect(() => {
    if (!showSpeedModal) setInitialFocus(true);
  }, [showSpeedModal]);

  if (!showSpeedModal) return null;

  return (
    <TVPlayerModal onClose={onClose}>
      <View style={styles.modalContainer}>
        <View style={styles.drawer}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.modalTitle}>播放倍速</Text>
              <Text style={styles.modalSubtitle}>当前速度 · {playbackRate}x</Text>
            </View>
            <StyledButton text="关闭" variant="ghost" onPress={onClose} style={styles.closeBtn} />
          </View>

          <FlatList
            data={SPEED_OPTIONS}
            numColumns={isNativeTV ? 2 : 3}
            key={isNativeTV ? "tv-2" : "m-3"}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.speedList}
            keyExtractor={(item) => `speed-${item.rate}`}
            renderItem={({ item }) => {
              const selected = playbackRate === item.rate;
              return (
                <StyledButton
                  text={`${selected ? "✓ " : ""}${item.label}`}
                  onPress={() => onSelectSpeed(item.rate)}
                  isSelected={selected}
                  hasTVPreferredFocus={(!isNativeTV || initialFocus) && selected}
                  onFocus={() => {
                    if (isNativeTV) setInitialFocus(false);
                  }}
                  style={styles.speedItem}
                  textStyle={styles.speedItemText}
                />
              );
            }}
          />
        </View>
      </View>
    </TVPlayerModal>
  );
};

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
    backgroundColor: "rgba(4, 6, 12, 0.42)",
    paddingVertical: isNativeTV ? 28 : 0,
    paddingRight: isNativeTV ? 28 : 0,
  },
  drawer: {
    width: isNativeTV ? 580 : 500,
    height: "100%",
    backgroundColor: "rgba(18, 22, 32, 0.94)",
    borderRadius: isNativeTV ? 26 : 0,
    borderWidth: isNativeTV ? 1 : 0,
    borderColor: "rgba(255, 255, 255, 0.14)",
    padding: isNativeTV ? 32 : 20,
    gap: 18,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  modalTitle: {
    color: "#FFFFFF",
    fontSize: isNativeTV ? 30 : 18,
    lineHeight: isNativeTV ? 38 : 24,
    fontWeight: "800",
  },
  modalSubtitle: {
    color: "#94A3B8",
    fontSize: isNativeTV ? 18 : 13,
    lineHeight: isNativeTV ? 24 : 18,
    marginTop: 4,
  },
  closeBtn: {
    minHeight: isNativeTV ? 48 : 38,
    paddingHorizontal: 18,
  },
  speedList: {
    paddingBottom: 20,
  },
  speedItem: {
    margin: 7,
    flex: 1,
    maxWidth: isNativeTV ? "47%" : "30%",
    minHeight: isNativeTV ? 64 : 44,
  },
  speedItemText: {
    fontSize: isNativeTV ? 22 : 16,
    lineHeight: isNativeTV ? 28 : 20,
  },
});

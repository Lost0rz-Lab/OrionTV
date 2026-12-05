import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import { TVPlayerModal } from "./tv/TVPlayerModal";
import { isNativeTV } from "./tv/TVFocusGate";
import usePlayerStore from "@/stores/playerStore";

export const EpisodeSelectionModal: React.FC = () => {
  const showEpisodeModal = usePlayerStore((s) => s.showEpisodeModal),
    episodes = usePlayerStore((s) => s.episodes),
    currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex),
    playEpisode = usePlayerStore((s) => s.playEpisode),
    setShowEpisodeModal = usePlayerStore((s) => s.setShowEpisodeModal);

  const [episodeGroupSize] = useState(24);
  const [selectedEpisodeGroup, setSelectedEpisodeGroup] = useState(0);

  useEffect(() => {
    if (showEpisodeModal) {
      setSelectedEpisodeGroup(Math.max(0, Math.floor(Math.max(0, currentEpisodeIndex) / episodeGroupSize)));
    }
  }, [showEpisodeModal, currentEpisodeIndex, episodeGroupSize]);

  const onSelectEpisode = (index: number) => {
    playEpisode(index);
    setShowEpisodeModal(false);
  };

  const onClose = () => {
    setShowEpisodeModal(false);
  };

  const [initialFocus, setInitialFocus] = useState(true);
  useEffect(() => {
    if (!showEpisodeModal) setInitialFocus(true);
  }, [showEpisodeModal]);

  if (!showEpisodeModal) return null;

  const safeGroup = Math.max(0, selectedEpisodeGroup);

  return (
    <TVPlayerModal onClose={onClose}>
      <View style={styles.modalContainer}>
        <View style={styles.drawer}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.modalTitle}>选择剧集</Text>
              <Text style={styles.modalSubtitle}>共 {episodes.length} 集 · 当前第 {Math.max(1, currentEpisodeIndex + 1)} 集</Text>
            </View>
            <StyledButton text="关闭" variant="ghost" onPress={onClose} style={styles.closeBtn} />
          </View>

          {episodes.length > episodeGroupSize && (
            <View style={styles.episodeGroupContainer}>
              {Array.from({ length: Math.ceil(episodes.length / episodeGroupSize) }, (_, groupIndex) => (
                <StyledButton
                  key={groupIndex}
                  text={`${groupIndex * episodeGroupSize + 1}-${Math.min((groupIndex + 1) * episodeGroupSize, episodes.length)}`}
                  onPress={() => setSelectedEpisodeGroup(groupIndex)}
                  isSelected={safeGroup === groupIndex}
                  style={styles.episodeGroupButton}
                  textStyle={styles.episodeGroupButtonText}
                />
              ))}
            </View>
          )}

          <FlatList
            data={episodes.slice(safeGroup * episodeGroupSize, (safeGroup + 1) * episodeGroupSize)}
            numColumns={isNativeTV ? 4 : 5}
            key={isNativeTV ? "tv-4" : "m-5"}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.episodeList}
            keyExtractor={(_, index) => `episode-${safeGroup * episodeGroupSize + index}`}
            renderItem={({ item, index }) => {
              const absoluteIndex = safeGroup * episodeGroupSize + index;
              const selected = currentEpisodeIndex === absoluteIndex;
              return (
                <StyledButton
                  text={item.title || `第 ${absoluteIndex + 1} 集`}
                  onPress={() => onSelectEpisode(absoluteIndex)}
                  isSelected={selected}
                  hasTVPreferredFocus={(!isNativeTV || initialFocus) && selected}
                  onFocus={() => {
                    if (isNativeTV) setInitialFocus(false);
                  }}
                  style={styles.episodeItem}
                  textStyle={styles.episodeItemText}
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
    width: isNativeTV ? 800 : 600,
    height: "100%",
    backgroundColor: "rgba(18, 22, 32, 0.94)",
    borderRadius: isNativeTV ? 26 : 0,
    borderWidth: isNativeTV ? 1 : 0,
    borderColor: "rgba(255, 255, 255, 0.14)",
    padding: isNativeTV ? 32 : 20,
    gap: 16,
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
  episodeGroupContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  episodeGroupButton: {
    minHeight: isNativeTV ? 44 : 36,
    paddingHorizontal: 14,
  },
  episodeGroupButtonText: {
    fontSize: isNativeTV ? 18 : 12,
    lineHeight: isNativeTV ? 24 : 16,
  },
  episodeList: {
    paddingBottom: 20,
  },
  episodeItem: {
    margin: 6,
    flex: 1,
    maxWidth: isNativeTV ? "23%" : "18%",
    minHeight: isNativeTV ? 58 : 42,
  },
  episodeItemText: {
    fontSize: isNativeTV ? 20 : 14,
    lineHeight: isNativeTV ? 26 : 18,
  },
});

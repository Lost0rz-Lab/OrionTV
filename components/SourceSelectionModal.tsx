import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import { TVPlayerModal } from "./tv/TVPlayerModal";
import { isNativeTV } from "./tv/TVFocusGate";
import useDetailStore from "@/stores/detailStore";
import usePlayerStore from "@/stores/playerStore";
import { api } from "@/services/api";
import { useDirectSamples } from "@/hooks/useDirectSamples";
import { directEpisode, directBenchmarkAvailable, sampleLabel, sourceSampleKey } from "@/services/directBenchmark";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("SourceSelectionModal");

export const SourceSelectionModal: React.FC = () => {
  const showSourceModal = usePlayerStore((s) => s.showSourceModal),
    setShowSourceModal = usePlayerStore((s) => s.setShowSourceModal),
    loadVideo = usePlayerStore((s) => s.loadVideo),
    currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex);
  const legacyResults = useDetailStore((s) => (api.isLibreTV ? undefined : s.searchResults)),
    legacyDetail = useDetailStore((s) => (api.isLibreTV ? null : s.detail));
  const playbackDetail = usePlayerStore((s) => s.playbackDetail),
    playbackSources = usePlayerStore((s) => s.playbackSources);
  const searchResults = api.isLibreTV ? playbackSources : legacyResults || [],
    detail = api.isLibreTV ? playbackDetail : legacyDetail;
  const probeEpisode = Math.max(0, currentEpisodeIndex);
  const samples = useDirectSamples(searchResults, probeEpisode, showSourceModal);

  const onSelectSource = (index: number) => {
    if (!searchResults[index]) return;
    logger.debug("onSelectSource", index, searchResults[index].source, detail?.source);
    if (searchResults[index].source !== detail?.source || String(searchResults[index].id) !== String(detail?.id)) {
      const newDetail = searchResults[index];
      if (!newDetail.episodes[probeEpisode]) return;
      if (!api.isLibreTV) void useDetailStore.getState().setDetail(newDetail);

      const status = usePlayerStore.getState().status;
      const currentPosition = api.isLibreTV ? 0 : status?.isLoaded ? status.positionMillis : undefined;
      void loadVideo({
        source: newDetail.source,
        id: newDetail.id.toString(),
        episodeIndex: probeEpisode,
        title: newDetail.title,
        position: currentPosition,
        fromPlayback: api.isLibreTV,
      });
    }
    setShowSourceModal(false);
  };

  const onClose = () => {
    setShowSourceModal(false);
  };

  const [initialFocus, setInitialFocus] = useState(true);
  useEffect(() => {
    if (!showSourceModal) setInitialFocus(true);
  }, [showSourceModal]);

  if (!showSourceModal) return null;

  return (
    <TVPlayerModal onClose={onClose}>
      <View style={styles.modalContainer}>
        <View style={styles.drawer}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1, marginRight: 16 }}>
              <Text style={styles.modalTitle}>切换播放线路</Text>
              <Text style={styles.modalSubtitle}>
                {api.isLibreTV && !!detail && detail.episodes.length > 1
                  ? "切换后从当前集数重新起播 · 实时直连测速中"
                  : `共 ${searchResults.length} 条可用线路`}
              </Text>
            </View>
            <StyledButton text="关闭" variant="ghost" onPress={onClose} style={styles.closeBtn} />
          </View>

          <FlatList
            data={searchResults}
            numColumns={2}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sourceList}
            keyExtractor={(item, index) => `source-${item.source}-${index}`}
            renderItem={({ item, index }) => {
              const selected = detail?.source === item.source && String(detail?.id) === String(item.id);
              const speedInfo = api.isLibreTV
                ? !directEpisode(item, probeEpisode)
                  ? "代理中转"
                  : !directBenchmarkAvailable()
                    ? "测速不可用"
                    : sampleLabel(samples[sourceSampleKey(item, probeEpisode)])
                : `${item.episodes.length} 集`;
              return (
                <StyledButton
                  text={`${selected ? "✓ " : ""}${item.source_name}\n${speedInfo}`}
                  onPress={() => onSelectSource(index)}
                  isSelected={selected}
                  hasTVPreferredFocus={(!isNativeTV || initialFocus) && selected}
                  onFocus={() => {
                    if (isNativeTV) setInitialFocus(false);
                  }}
                  style={styles.sourceItem}
                  textStyle={styles.sourceItemText}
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
    width: isNativeTV ? 780 : 600,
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
  sourceList: {
    paddingBottom: 20,
  },
  sourceItem: {
    margin: 7,
    flex: 1,
    maxWidth: "48%",
    minHeight: isNativeTV ? 86 : 58,
  },
  sourceItemText: {
    fontSize: isNativeTV ? 20 : 14,
    lineHeight: isNativeTV ? 27 : 20,
    textAlign: "center",
  },
});

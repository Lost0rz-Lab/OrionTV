import React, { useState, useEffect, useMemo } from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import { TVPlayerModal } from "./tv/TVPlayerModal";
import { isNativeTV } from "./tv/TVFocusGate";
import useDetailStore, { SearchResultWithResolution } from "@/stores/detailStore";
import usePlayerStore from "@/stores/playerStore";
import { api } from "@/services/api";
import { chooseBestPlaybackSource } from "@/utils/tvSourcePolicy";
import { rankDirect, speedTone, useDirectSamples } from "@/hooks/useDirectSamples";
import {
  directEpisode,
  directBenchmarkAvailable,
  sampleLabel,
  sourceAffinityScore,
  sourceSampleKey,
} from "@/services/directBenchmark";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("SourceSelectionModal");
const EMPTY_SOURCES: SearchResultWithResolution[] = [];

export const SourceSelectionModal: React.FC = () => {
  const showSourceModal = usePlayerStore((s) => s.showSourceModal),
    setShowSourceModal = usePlayerStore((s) => s.setShowSourceModal),
    switchPlaybackSource = usePlayerStore((s) => s.switchPlaybackSource),
    currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex),
    playbackSamples = usePlayerStore((s) => s.playbackSamples);
  const legacyResults = useDetailStore((s) => (api.isLibreTV ? undefined : s.searchResults)),
    legacyDetail = useDetailStore((s) => (api.isLibreTV ? null : s.detail));
  const playbackDetail = usePlayerStore((s) => s.playbackDetail),
    playbackSources = usePlayerStore((s) => s.playbackSources);
  const searchResults = api.isLibreTV ? playbackSources : legacyResults || EMPTY_SOURCES,
    detail = api.isLibreTV ? playbackDetail : legacyDetail;
  const probeEpisode = Math.max(0, currentEpisodeIndex);

  const samples = useDirectSamples(searchResults, probeEpisode, showSourceModal && api.isLibreTV, undefined, {
    primarySourceKey: detail ? detail.source + ":" + detail.id : undefined,
    seedSamples: playbackSamples,
  });

  const orderedResults = useMemo(
    () => (api.isLibreTV ? rankDirect(searchResults, samples, probeEpisode) : searchResults),
    [searchResults, samples, probeEpisode]
  );

  const recommendation = useMemo(() => {
    if (!api.isLibreTV || !detail) return undefined;
    return chooseBestPlaybackSource(
      detail,
      orderedResults,
      probeEpisode,
      (item, i) => samples[sourceSampleKey(item, i)],
      sourceAffinityScore
    );
  }, [detail, orderedResults, probeEpisode, samples]);

  const onSelectSource = (target: SearchResultWithResolution) => {
    if (!target) return;
    logger.debug("onSelectSource", target.source, detail?.source);
    if (target.source !== detail?.source || String(target.id) !== String(detail?.id)) {
      void switchPlaybackSource(target);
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
                {api.isLibreTV
                  ? `共 ${orderedResults.length} 条线路 · 按本地实测速率置顶并保留当前播放进度`
                  : `共 ${orderedResults.length} 条可用线路`}
              </Text>
            </View>
            <StyledButton text="关闭" variant="ghost" onPress={onClose} style={styles.closeBtn} />
          </View>

          <FlatList
            data={orderedResults}
            numColumns={2}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sourceList}
            keyExtractor={(item) => `source-${item.source}-${item.id}`}
            renderItem={({ item }) => {
              const selected = detail?.source === item.source && String(detail?.id) === String(item.id);
              const isRec = Boolean(recommendation && recommendation.source === item.source && String(recommendation.id) === String(item.id));
              const hasDirect = Boolean(directEpisode(item, probeEpisode));
              const sample = samples[sourceSampleKey(item, probeEpisode)];
              const tone = speedTone(sample, hasDirect);
              const speedInfo = api.isLibreTV
                ? !hasDirect
                  ? "代理中转"
                  : !directBenchmarkAvailable()
                    ? "本机测速不可用"
                    : sampleLabel(sample)
                : [item.resolution, `${item.episodes.length} 集`].filter(Boolean).join(" · ");

              return (
                <StyledButton
                  onPress={() => onSelectSource(item)}
                  isSelected={selected}
                  hasTVPreferredFocus={(!isNativeTV || initialFocus) && selected}
                  onFocus={() => {
                    if (isNativeTV) setInitialFocus(false);
                  }}
                  style={styles.sourceItem}
                >
                  <View style={styles.cardInner}>
                    <View style={styles.cardTopRow}>
                      <Text style={styles.sourceTitle} numberOfLines={1}>
                        {selected ? "✓ " : ""}
                        {item.source_name}
                      </Text>
                      {isRec ? (
                        <View style={styles.recPill}>
                          <Text style={styles.recPillText}>推荐</Text>
                        </View>
                      ) : item.resolution ? (
                        <View style={styles.resPill}>
                          <Text style={styles.resPillText}>{item.resolution}</Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.cardBottomRow}>
                      {api.isLibreTV && <View style={[styles.statusDot, { backgroundColor: tone.dot }]} />}
                      <Text
                        style={[styles.speedText, api.isLibreTV && { color: tone.text }]}
                        numberOfLines={1}
                      >
                        {speedInfo}
                      </Text>
                    </View>
                  </View>
                </StyledButton>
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
    backgroundColor: "rgba(18, 22, 32, 0.95)",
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
    minHeight: isNativeTV ? 96 : 66,
  },
  cardInner: {
    width: "100%",
    gap: isNativeTV ? 8 : 4,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  cardTopRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sourceTitle: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: isNativeTV ? 20 : 15,
    lineHeight: isNativeTV ? 26 : 20,
    fontWeight: "700",
  },
  recPill: {
    backgroundColor: "rgba(52, 211, 153, 0.22)",
    borderWidth: 1,
    borderColor: "rgba(52, 211, 153, 0.48)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  recPillText: {
    color: "#6EE7B7",
    fontSize: isNativeTV ? 14 : 11,
    lineHeight: isNativeTV ? 18 : 14,
    fontWeight: "700",
  },
  resPill: {
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  resPillText: {
    color: "#E2E8F0",
    fontSize: isNativeTV ? 13 : 11,
    lineHeight: isNativeTV ? 17 : 14,
    fontWeight: "600",
  },
  cardBottomRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  speedText: {
    flex: 1,
    color: "#CBD5E1",
    fontSize: isNativeTV ? 16 : 12,
    lineHeight: isNativeTV ? 22 : 16,
    fontWeight: "600",
  },
});

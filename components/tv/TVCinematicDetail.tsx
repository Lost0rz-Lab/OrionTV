import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { FontAwesome } from "@expo/vector-icons";
import { api } from "@/services/api";
import { useTVDoubanDetail } from "@/hooks/useTVDoubanDetail";
import { PlayRecordManager } from "@/services/storage";
import { resumeForSource } from "@/utils/tvResume";
import { chooseBestPlaybackSource, chooseMeasuredSource } from "@/utils/tvSourcePolicy";
import { useSettingsStore } from "@/stores/settingsStore";
import { storageConfig } from "@/services/storageConfig";
import { useTVArtwork } from "@/hooks/useTVArtwork";
import { useDirectSamples, rankDirect, speedTone } from "@/hooks/useDirectSamples";
import {
  createDirectBenchmarkSession,
  directBenchmarkAvailable,
  directEpisode,
  sampleLabel,
  sourceAffinityScore,
  sourceSampleKey,
  DirectSample,
} from "@/services/directBenchmark";
import type { SearchResultWithResolution } from "@/stores/detailStore";
import { CatalogIdentity, explicitMediaType, matchesCatalogIdentity } from "@/utils/tvMediaIdentity";
import { TVFocusScope, TVFocusRow, TVFocusCell } from "./TVFocusScope";
import TVCinematicBackground, { TVPageAmbient } from "./TVCinematicBackground";
import { useTVPalette } from "@/hooks/useTVPalette";
import { useTVBackdrop } from "@/hooks/useTVBackdrop";
import { heroMinHeight } from "@/utils/tvPresentationPolicy";
import TVCinematicButton from "./TVCinematicButton";

type Props = {
  detail: SearchResultWithResolution | null;
  results: SearchResultWithResolution[];
  identity?: CatalogIdentity;
  catalogRoute?: boolean;
  catalogPoster?: string;
  associationLabel?: string;
  searchLabel?: string;
  initialSourcePinned?: boolean;
  discoveryError: string | null;
  loadingMore: boolean;
  partial: boolean;
  favorite: boolean;
  onSelect: (item: SearchResultWithResolution) => void;
  onPlay: (
    index: number,
    position?: number,
    source?: SearchResultWithResolution,
    explicit?: boolean,
    samples?: Record<string, DirectSample>
  ) => void;
  onFavorite: () => void;
  onRetry: () => void;
  onBack: () => void;
  onSearch?: () => void;
};

const EPISODE_PAGE_SIZE = 20;
const chunk = <T,>(items: T[], n: number) => Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, (i + 1) * n));
const idOf = (x: SearchResultWithResolution) => x.source + ":" + x.id;

export default function TVCinematicDetail({
  detail,
  results,
  identity,
  catalogRoute,
  catalogPoster,
  associationLabel,
  searchLabel,
  initialSourcePinned,
  discoveryError,
  loadingMore,
  partial,
  favorite,
  onSelect,
  onPlay,
  onFavorite,
  onRetry,
  onBack,
  onSearch,
}: Props) {
  const { width, height } = useWindowDimensions(),
    focused = useIsFocused();
  const base = useSettingsStore((s) => s.apiBaseUrl),
    scope = storageConfig.scope;
  const valid = identity && (!detail || matchesCatalogIdentity(detail, identity)) ? identity : undefined;
  const type = valid?.type || explicitMediaType(detail?.type_name);
  const title = valid?.title || detail?.title || "",
    year = valid?.year || detail?.year || "";

  const workKey = JSON.stringify([base, scope, title, year, type || ""]);
  const poster = typeof catalogPoster === "string" && /^https:\/\//i.test(catalogPoster) ? catalogPoster : "";
  const fallback = useRef({ key: workKey, poster: poster || detail?.poster, desc: detail?.desc });
  if (fallback.current.key !== workKey) fallback.current = { key: workKey, poster: poster || detail?.poster, desc: detail?.desc };
  if (!fallback.current.poster && detail?.poster) fallback.current.poster = detail.poster;
  if (!fallback.current.desc && detail?.desc) fallback.current.desc = detail.desc;

  const artwork = useTVArtwork({ type: type || "movie", title, year, active: focused && !!type && !associationLabel });
  const meta = useTVDoubanDetail(valid?.doubanId, valid?.type || "movie", title, year, focused)?.data;
  const [failedLogo, setFailedLogo] = useState("");
  const logo = artwork?.logo && failedLogo !== artwork.logo ? artwork.logo : undefined;
  const [expanded, setExpanded] = useState(false);
  const [plotExpanded, setPlotExpanded] = useState(false);
  useEffect(() => {
    setPlotExpanded(false);
  }, [workKey]);
  const selectedKey = detail ? idOf(detail) : "";
  const resumeKey = JSON.stringify([workKey, selectedKey]);
  const [resumeState, setResumeState] = useState<{ key: string; value: { index: number; position: number; percent: number } | null } | null>(null);

  useEffect(() => {
    if (!focused || !detail) return;
    let active = true;
    void PlayRecordManager.get(detail.source, String(detail.id))
      .then((record) => {
        if (active) setResumeState({ key: resumeKey, value: resumeForSource(record, detail) });
      })
      .catch(() => {
        if (active) setResumeState({ key: resumeKey, value: null });
      });
    return () => {
      active = false;
    };
  }, [focused, resumeKey, detail?.episodes.length]);

  const resume = resumeState?.key === resumeKey ? resumeState.value : null;
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const probeSession = useMemo(() => createDirectBenchmarkSession(), [workKey, focused, refreshEpoch]);
  const [manual, setManual] = useState(Boolean(initialSourcePinned));
  const [confirmedSource, setConfirmedSource] = useState("");
  const catalogNeedsChoice = !!catalogRoute && (loadingMore || partial);
  const explicitlySelected = !!selectedKey && confirmedSource === selectedKey;
  const [episodeTarget, setEpisodeTarget] = useState<number | null>(null);
  const defaultIndex = resume?.index || 0;
  const [probeIndex, setProbeIndex] = useState(defaultIndex);
  const targetIndex = episodeTarget !== null && episodeTarget < (detail?.episodes.length || 0) ? episodeTarget : defaultIndex;

  const totalEpisodes = detail?.episodes.length || 0;
  const groupCount = Math.ceil(totalEpisodes / EPISODE_PAGE_SIZE);
  const [episodeGroup, setEpisodeGroup] = useState(0);
  useEffect(() => {
    setEpisodeGroup(Math.max(0, Math.min(Math.floor(defaultIndex / EPISODE_PAGE_SIZE), Math.max(0, groupCount - 1))));
  }, [defaultIndex, selectedKey, groupCount]);

  useEffect(() => {
    if (!focused) return;
    const t = setTimeout(() => setProbeIndex(targetIndex), 350);
    return () => clearTimeout(t);
  }, [targetIndex, focused]);
  useEffect(() => {
    setEpisodeTarget(null);
  }, [selectedKey]);

  const samples = useDirectSamples(results, probeIndex, focused && api.isLibreTV && !!detail, probeSession, {
    maxProbes: expanded ? undefined : 4,
    fastEnoughMBps: expanded ? undefined : 3.0,
    primarySourceKey: selectedKey || undefined,
    reuseSameHost: !expanded,
  });

  const recommendation = useMemo(() => {
    if (!api.isLibreTV || !detail) return undefined;
    return (
      chooseBestPlaybackSource(
        detail,
        results,
        probeIndex,
        (item, i) => samples[sourceSampleKey(item, i)],
        sourceAffinityScore
      ) || chooseMeasuredSource(detail, results, probeIndex, (item, i) => samples[sourceSampleKey(item, i)])
    );
  }, [detail, results, probeIndex, samples]);

  const start = (index: number, position?: number) => {
    if (!detail || (catalogNeedsChoice && !explicitlySelected)) return;
    const canAuto = !manual && !explicitlySelected && (!catalogRoute || (!loadingMore && !partial));
    const best = canAuto
      ? chooseBestPlaybackSource(
          detail,
          results,
          index,
          (item, i) => samples[sourceSampleKey(item, i)],
          sourceAffinityScore
        )
      : undefined;
    const chosen = best || detail;
    const resolvedPos = position ?? (resumeState?.key === resumeKey && !resume ? 0 : undefined);
    onPlay(index, resolvedPos, chosen, explicitlySelected, samples);
  };

  const ordered = useMemo(() => (api.isLibreTV ? rankDirect(results, samples, probeIndex) : results), [results, samples, probeIndex]);
  const sourceCols = Math.max(2, Math.min(4, Math.floor((width - 112) / 310)));
  const episodeCols = Math.max(3, Math.min(5, Math.floor((width - 112) / 220)));
  const episodeWidth = Math.floor((width - 112 - (episodeCols - 1) * 14) / episodeCols);

  const safeGroup = Math.max(0, Math.min(episodeGroup, Math.max(0, groupCount - 1)));
  const pageStart = safeGroup * EPISODE_PAGE_SIZE;
  const visibleEpisodes = (detail?.episodes || []).slice(pageStart, pageStart + EPISODE_PAGE_SIZE);
  const sources = chunk(ordered, sourceCols);
  const episodeRows = chunk(visibleEpisodes, episodeCols);
  const series = type === "tv" || Boolean(detail && detail.episodes.length > 1);
  const playable = Boolean(detail?.episodes.length) && (!catalogNeedsChoice || explicitlySelected);

  const plotText = meta?.synopsis || artwork?.synopsis || fallback.current.desc || "暂无剧情简介";
  const canExpandPlot = plotText.length > 110;

  const actions: { label: string; fn: () => void; primary?: boolean; selected?: boolean }[] = [
    ...(playable
      ? [
          {
            label: resume ? (series ? `▶ 继续第 ${resume.index + 1} 集` : "▶ 继续观看") : series ? "▶ 播放第 1 集" : "▶ 立即播放",
            fn: () => start(defaultIndex, resume?.position),
            primary: true,
          },
        ]
      : []),
    ...(catalogNeedsChoice && detail && !explicitlySelected ? [{ label: "选择播放片源", fn: () => setExpanded(true), primary: true }] : []),
    ...(detail ? [{ label: favorite ? "★ 已收藏" : "☆ 收藏", fn: onFavorite, selected: favorite }] : []),
    ...(results.length > 0
      ? [
          {
            label: expanded ? `收起片源 (${results.length})` : `切换片源 · ${results.length}`,
            fn: () => setExpanded((v) => !v),
            selected: expanded,
          },
        ]
      : []),
    ...(canExpandPlot ? [{ label: plotExpanded ? "收起简介 ▴" : "完整简介 ▾", fn: () => setPlotExpanded((v) => !v), selected: plotExpanded }] : []),
    ...(!loadingMore && (partial || discoveryError) ? [{ label: "重新搜索片源", fn: onRetry }] : []),
    ...(onSearch ? [{ label: searchLabel || "重新搜索关联", fn: onSearch }] : []),
    { label: "‹ 返回", fn: onBack },
  ];

  const rows = [
    { key: "actions", count: actions.length },
    ...(expanded && api.isLibreTV && results.length > 0 ? [{ key: "source-controls", count: 1 }] : []),
    ...(expanded ? sources.map((r, i) => ({ key: "source" + i, count: r.length })) : []),
    ...(series && playable && groupCount > 1 ? [{ key: "episode-groups", count: groupCount }] : []),
    ...(series && playable ? episodeRows.map((r, i) => ({ key: "episode" + i, count: r.length })) : []),
  ];

  const sample = (item: SearchResultWithResolution) =>
    !api.isLibreTV
      ? "标准线路"
      : !directEpisode(item, probeIndex)
        ? "代理中转"
        : !directBenchmarkAvailable()
          ? "本机测速不可用"
          : sampleLabel(samples[sourceSampleKey(item, probeIndex)]);

  const [failedPoster, setFailedPoster] = useState("");
  const displayPoster =
    artwork?.poster && artwork.poster !== failedPoster ? { uri: artwork.poster } : fallback.current.poster ? api.getImageSource(fallback.current.poster) : undefined;
  const onPosterError = () => {
    if (artwork?.poster && displayPoster?.uri === artwork.poster) setFailedPoster(artwork.poster);
  };
  const backdrop = useTVBackdrop(artwork?.backdrop);
  const { palette, onPalette } = useTVPalette(JSON.stringify([workKey, backdrop.backdrop, displayPoster?.uri]));

  const autoMatchedSource = !manual && !explicitlySelected && (!catalogRoute || (!loadingMore && !partial)) && recommendation ? recommendation : detail;
  const currentTone = autoMatchedSource
    ? speedTone(samples[sourceSampleKey(autoMatchedSource, probeIndex)], Boolean(directEpisode(autoMatchedSource, probeIndex)))
    : null;
  const genrePills = (meta?.genres || [detail?.type_name]).filter(Boolean).slice(0, 3) as string[];

  return (
    <View style={s.screen}>
      <TVPageAmbient palette={palette} backdrop={backdrop.landscape ? backdrop.backdrop : undefined} poster={displayPoster} onPosterError={onPosterError} />
      <TVFocusScope rows={rows}>
        <ScrollView showsVerticalScrollIndicator={false} removeClippedSubviews={false} contentContainerStyle={{ paddingBottom: 76 }}>
          <View style={[s.hero, { minHeight: heroMinHeight(height, backdrop.landscape, true) }]}>
            <TVCinematicBackground
              palette={palette}
              onPalette={focused ? onPalette : undefined}
              backdrop={backdrop.backdrop}
              onBackdropLoad={backdrop.onLoad}
              onBackdropError={backdrop.onError}
              poster={displayPoster}
              onPosterError={onPosterError}
            />
            <View style={s.heroColumns}>
              <View style={s.posterFrame}>
                {displayPoster ? (
                  <Image source={displayPoster} resizeMode="cover" style={s.posterImage} onError={onPosterError} />
                ) : (
                  <FontAwesome name="film" size={52} color="#64748B" />
                )}
              </View>

              <View style={s.heroInfo}>
                {logo ? (
                  <Image source={{ uri: logo }} resizeMode="contain" style={s.logo} onError={() => setFailedLogo(logo)} />
                ) : (
                  <Text style={s.title} numberOfLines={2}>
                    {title}
                  </Text>
                )}

                <View style={s.badgeRow}>
                  {meta?.rating ? (
                    <View style={s.goldBadge}>
                      <Text style={s.goldBadgeText}>★ 豆瓣 {meta.rating}</Text>
                    </View>
                  ) : null}
                  {year ? (
                    <View style={s.metaBadge}>
                      <Text style={s.metaBadgeText}>{year}</Text>
                    </View>
                  ) : null}
                  {artwork?.runtime ? (
                    <View style={s.metaBadge}>
                      <Text style={s.metaBadgeText}>{artwork.runtime} 分钟</Text>
                    </View>
                  ) : null}
                  {genrePills.map((g) => (
                    <View key={g} style={s.metaBadge}>
                      <Text style={s.metaBadgeText}>{g}</Text>
                    </View>
                  ))}
                  {series && detail ? (
                    <View style={s.metaBadge}>
                      <Text style={s.metaBadgeText}>共 {detail.episodes.length} 集</Text>
                    </View>
                  ) : null}
                  {autoMatchedSource && currentTone ? (
                    <View style={s.sourceStatusPill}>
                      <View style={[s.statusDot, { backgroundColor: currentTone.dot }]} />
                      <Text style={[s.sourceStatusText, { color: currentTone.text }]} numberOfLines={1}>
                        {detail && idOf(autoMatchedSource) !== idOf(detail) ? `智能优选 · ${autoMatchedSource.source_name}` : autoMatchedSource.source_name}
                        {api.isLibreTV ? ` · ${sample(autoMatchedSource)}` : ""}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {!!associationLabel && <Text style={s.associationNote}>{associationLabel}</Text>}

                <Text style={s.plot} numberOfLines={plotExpanded ? undefined : 4}>
                  {plotText}
                </Text>

                {!detail && (
                  <View style={s.sectionHeader}>
                    {loadingMore && <ActivityIndicator color="#FFFFFF" />}
                    <Text style={s.secondary}>{loadingMore ? "正在检索全站高清片源…" : discoveryError || "暂无可播放片源"}</Text>
                  </View>
                )}

                <TVFocusRow style={s.actions}>
                  {actions.map((a, i) => (
                    <TVFocusCell key={a.label} row="actions" index={i}>
                      <TVCinematicButton label={a.label} onPress={a.fn} primary={a.primary} selected={a.selected} preferred={i === 0} />
                    </TVFocusCell>
                  ))}
                </TVFocusRow>
              </View>
            </View>
          </View>

          <View style={s.body}>
            {expanded && results.length > 0 && (
              <View style={s.sectionBlock}>
                <View style={s.sectionTitleBar}>
                  <View>
                    <Text style={s.heading}>播放线路 · {results.length}</Text>
                    {api.isLibreTV && (
                      <Text style={s.secondary}>
                        第 {probeIndex + 1} 集本地宽带实测与亲和度排序{manual ? " · 已锁定手动来源" : ""}
                        {recommendation ? ` · 最优 ${recommendation.source_name}` : ""}
                      </Text>
                    )}
                  </View>
                  {api.isLibreTV && (
                    <TVFocusRow>
                      <TVFocusCell row="source-controls" index={0}>
                        <TVCinematicButton label="重新测速" disabled={!directBenchmarkAvailable()} onPress={() => setRefreshEpoch((v) => v + 1)} />
                      </TVFocusCell>
                    </TVFocusRow>
                  )}
                </View>

                {sources.map((row, r) => (
                  <TVFocusRow key={r} style={s.row}>
                    {row.map((item, i) => {
                      const isSelected = selectedKey === idOf(item);
                      const isRec = Boolean(recommendation && idOf(recommendation) === idOf(item));
                      const tone = speedTone(samples[sourceSampleKey(item, probeIndex)], Boolean(directEpisode(item, probeIndex)));
                      return (
                        <TVFocusCell key={idOf(item)} row={"source" + r} index={i}>
                          <TVCinematicButton
                            label={item.source_name}
                            selected={isSelected}
                            style={[s.sourceCard, { backgroundColor: palette.panel }]}
                            onPress={() => {
                              setManual(true);
                              setConfirmedSource(idOf(item));
                              onSelect(item);
                            }}
                          >
                            <View style={s.sourceCardTop}>
                              <Text style={s.sourceTitle} numberOfLines={1}>
                                {isSelected ? "✓ " : ""}
                                {item.source_name}
                              </Text>
                              {isRec && (
                                <View style={s.recBadge}>
                                  <Text style={s.recBadgeText}>推荐</Text>
                                </View>
                              )}
                            </View>
                            <Text style={s.sourceMetaText}>{item.episodes.length} 集可用</Text>
                            <View style={s.speedLine}>
                              <View style={[s.statusDot, { backgroundColor: tone.dot }]} />
                              <Text style={[s.speedText, { color: tone.text }]} numberOfLines={1}>
                                {sample(item)}
                              </Text>
                            </View>
                          </TVCinematicButton>
                        </TVFocusCell>
                      );
                    })}
                  </TVFocusRow>
                ))}
              </View>
            )}

            {series && detail && playable && (
              <View style={s.sectionBlock}>
                <View style={s.sectionTitleBar}>
                  <Text style={s.heading}>剧集选集 · 共 {detail.episodes.length} 集</Text>
                  {resume ? <Text style={s.secondary}>上次观看至第 {resume.index + 1} 集（{resume.percent}%）</Text> : null}
                </View>

                {groupCount > 1 && (
                  <TVFocusRow style={s.groupTabsRow}>
                    {Array.from({ length: groupCount }, (_, g) => {
                      const from = g * EPISODE_PAGE_SIZE + 1;
                      const to = Math.min((g + 1) * EPISODE_PAGE_SIZE, totalEpisodes);
                      return (
                        <TVFocusCell key={g} row="episode-groups" index={g}>
                          <TVCinematicButton
                            label={`${from}-${to}`}
                            selected={safeGroup === g}
                            style={s.groupPill}
                            onPress={() => setEpisodeGroup(g)}
                          />
                        </TVFocusCell>
                      );
                    })}
                  </TVFocusRow>
                )}

                {episodeRows.map((row, r) => (
                  <TVFocusRow key={r} style={s.row}>
                    {row.map((_, i) => {
                      const index = pageStart + r * episodeCols + i;
                      const active = resume?.index === index;
                      return (
                        <TVFocusCell key={index} row={"episode" + r} index={i}>
                          <TVCinematicButton
                            style={[s.episodeCard, { width: episodeWidth, backgroundColor: palette.panel }]}
                            label={"第 " + (index + 1) + " 集"}
                            selected={active}
                            onFocus={() => setEpisodeTarget(index)}
                            onPress={() => start(index, active ? resume?.position : undefined)}
                          >
                            <View style={s.episodeInner}>
                              <Text style={s.episodeLabelText}>第 {String(index + 1).padStart(2, "0")} 集</Text>
                              {active ? <Text style={s.episodeResumeTag}>▶ {resume!.percent}%</Text> : null}
                            </View>
                            {active && (
                              <View style={s.episodeProgress}>
                                <View
                                  style={{
                                    height: 4,
                                    width: Math.round((episodeWidth * resume!.percent) / 100),
                                    backgroundColor: "#60A5FA",
                                  }}
                                />
                              </View>
                            )}
                          </TVCinematicButton>
                        </TVFocusCell>
                      );
                    })}
                  </TVFocusRow>
                ))}
              </View>
            )}

            {!!(meta?.directors?.length || meta?.actors?.length || artwork?.cast?.length) && (
              <View style={s.sectionBlock}>
                <Text style={s.heading}>演职人员</Text>
                {!!meta?.directors?.length && <Text style={s.directorText}>导演：{meta.directors.join(" / ")}</Text>}
                {artwork?.cast?.some((person) => person.portrait) ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.castGrid}>
                    {artwork.cast.map((person, i) => (
                      <View key={i} style={s.castCard}>
                        <View style={s.castPortraitWrap}>
                          <Text style={s.castFallback}>演员</Text>
                          {person.portrait && <Image source={{ uri: person.portrait }} resizeMode="cover" style={StyleSheet.absoluteFillObject} />}
                        </View>
                        <Text style={s.castName} numberOfLines={1}>
                          {person.name}
                        </Text>
                        {!!person.character && (
                          <Text style={s.castRole} numberOfLines={1}>
                            {person.character}
                          </Text>
                        )}
                      </View>
                    ))}
                  </ScrollView>
                ) : (
                  <Text style={s.secondary}>主演：{(artwork?.cast?.length ? artwork.cast.map((person) => person.name) : meta?.actors || []).join(" / ")}</Text>
                )}
              </View>
            )}
            {artwork && <Text style={s.tmdbNote}>影视剧照及演职员资料来源：TMDB</Text>}
          </View>
        </ScrollView>
      </TVFocusScope>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0B0D13" },
  hero: { justifyContent: "flex-end", paddingTop: 56, paddingBottom: 42, paddingHorizontal: 56 },
  heroColumns: { flexDirection: "row", alignItems: "flex-end", gap: 38, zIndex: 5 },
  posterFrame: {
    width: 244,
    height: 366,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "rgba(22, 27, 38, 0.90)",
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.58,
    shadowRadius: 24,
  },
  posterImage: { width: "100%", height: "100%" },
  heroInfo: { flex: 1, maxWidth: 1120, gap: 16 },
  logo: { width: "74%", maxWidth: 520, height: 112 },
  title: { color: "#FFFFFF", fontSize: 54, lineHeight: 64, fontWeight: "800", letterSpacing: 0.3 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  goldBadge: {
    backgroundColor: "rgba(251, 191, 36, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(251, 191, 36, 0.45)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  goldBadgeText: { color: "#FBBF24", fontSize: 18, lineHeight: 23, fontWeight: "700" },
  metaBadge: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 5,
  },
  metaBadgeText: { color: "#F1F5F9", fontSize: 18, lineHeight: 23, fontWeight: "600" },
  sourceStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(15, 20, 30, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
    maxWidth: 460,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  sourceStatusText: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  associationNote: { fontSize: 19, lineHeight: 26, color: "#93C5FD", fontWeight: "600" },
  plot: { color: "#E6EAF2", fontSize: 22, lineHeight: 33, maxWidth: 960 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 4 },
  body: { paddingHorizontal: 56, paddingTop: 12, gap: 22 },
  sectionBlock: { gap: 12 },
  sectionTitleBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  heading: { fontSize: 30, lineHeight: 38, fontWeight: "700", color: "#FFFFFF" },
  secondary: { fontSize: 20, lineHeight: 28, color: "#AAB4C4" },
  directorText: { fontSize: 20, lineHeight: 28, color: "#CBD5E1", marginBottom: 6 },
  row: { flexDirection: "row", gap: 14, marginVertical: 5, width: "100%" },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  sourceCard: {
    width: 288,
    minHeight: 112,
    paddingHorizontal: 20,
    paddingVertical: 16,
    alignItems: "flex-start",
    justifyContent: "space-between",
    borderRadius: 18,
  },
  sourceCardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 8 },
  sourceTitle: { fontSize: 21, lineHeight: 27, fontWeight: "700", color: "#FFFFFF", flex: 1 },
  recBadge: {
    backgroundColor: "rgba(52, 211, 153, 0.22)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: "rgba(52, 211, 153, 0.48)",
  },
  recBadgeText: { color: "#6EE7B7", fontSize: 14, lineHeight: 18, fontWeight: "700" },
  sourceMetaText: { fontSize: 17, lineHeight: 22, color: "#A1ACC0" },
  speedLine: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  speedText: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  groupTabsRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 6 },
  groupPill: { minHeight: 46, paddingHorizontal: 20, paddingVertical: 8 },
  episodeCard: {
    minWidth: 0,
    height: 68,
    paddingHorizontal: 18,
    paddingVertical: 0,
    borderRadius: 14,
    overflow: "hidden",
    justifyContent: "center",
  },
  episodeInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
  },
  episodeLabelText: { color: "#F8FAFC", fontSize: 21, lineHeight: 26, fontWeight: "700" },
  episodeResumeTag: { color: "#60A5FA", fontSize: 16, lineHeight: 20, fontWeight: "700" },
  episodeProgress: { position: "absolute", bottom: 0, left: 0, right: 0, height: 4, backgroundColor: "rgba(255,255,255,0.18)" },
  castGrid: { flexDirection: "row", gap: 20, paddingVertical: 6, paddingRight: 28 },
  castCard: { width: 132, alignItems: "center", gap: 6 },
  castPortraitWrap: {
    width: 124,
    height: 168,
    borderRadius: 14,
    backgroundColor: "#1B202C",
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  castFallback: { fontSize: 17, color: "#64748B" },
  castName: { color: "#F1F5F9", fontSize: 19, lineHeight: 24, fontWeight: "600", textAlign: "center" },
  castRole: { color: "#94A3B8", fontSize: 16, lineHeight: 21, textAlign: "center" },
  tmdbNote: { color: "#64748B", fontSize: 16, lineHeight: 22, marginTop: 8 },
});

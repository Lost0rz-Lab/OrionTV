import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { channelForFeed, channelFeed, channelAvailable, channelFilterTags } from "@/utils/tvChannels";
import { useIsFocused } from "@react-navigation/native";
import TVTopNav, { useTVNav } from "./TVTopNav";
import TVCinematicButton from "./TVCinematicButton";
import { TVEmptyStateCard, TVPosterSkeletonGrid } from "./TVCinematicBackground";
import { api, DoubanItem } from "@/services/api";
import {
  appendCatalogPage,
  catalogAutoFill,
  nearCatalogEnd,
  CatalogProgress,
  catalogRequestKey,
  continueSpecialty,
} from "@/utils/tvCatalogPaging";
import { catalogOnFocus } from "@/utils/tvPresentationPolicy";
import { storageConfig } from "@/services/storageConfig";
import useAuthStore from "@/stores/authStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useApiConfig, getApiConfigErrorMessage } from "@/hooks/useApiConfig";
import VideoCard, { TV_POSTER_PITCH } from "@/components/VideoCard.tv";
import { TVFocusCell, TVFocusRow, TVFocusScope } from "./TVFocusScope";

const PAGE = 24;
type CatalogState = CatalogProgress<DoubanItem> & { key: string; loading: boolean; error: boolean; requests: number };
const initial = (key: string): CatalogState => ({ key, items: [], next: 0, more: true, noGrowth: 0, loading: false, error: false, requests: 0 });

export default function TVCatalogScreen({ type }: { type: "movie" | "tv" }) {
  const router = useRouter();
  const focused = useIsFocused(),
    params = useLocalSearchParams<{ tag?: string }>(),
    { width } = useWindowDimensions();
  const signedIn = useAuthStore((s) => s.isLoggedIn),
    base = useSettingsStore((s) => s.apiBaseUrl);
  const config = useApiConfig();
  const categories = useSettingsStore((s) => s.serverConfig?.Categories);
  const channel = channelForFeed(type, params.tag),
    feed = channelFeed(channel);
  const filterTags = useMemo(() => channelFilterTags(channel, categories), [channel, categories]);
  const [selectedTag, setSelectedTag] = useState<string>(() =>
    typeof params.tag === "string" && params.tag.trim() ? params.tag : feed.tag
  );

  useEffect(() => {
    if (typeof params.tag === "string" && filterTags.includes(params.tag)) {
      setSelectedTag(params.tag);
    } else {
      setSelectedTag((prev) => (filterTags.includes(prev) ? prev : feed.tag));
    }
  }, [channel, params.tag, filterTags, feed.tag]);

  const tag = filterTags.includes(selectedTag) ? selectedTag : feed.tag;
  const available =
    config.state === "valid" &&
    (channelAvailable(channel, categories) || (Array.isArray(categories?.[feed.type]) && categories![feed.type].includes(tag)));
  const nav = useTVNav(channel, signedIn);
  const key = JSON.stringify([base, storageConfig.scope, signedIn, channel, tag, available]);
  const [state, setState] = useState<CatalogState>(() => initial(key));
  const latest = useRef(state);
  latest.current = state;
  const live = useRef(key),
    busy = useRef<string | null>(null),
    generation = useRef(0),
    request = useRef<AbortController | null>(null);
  const completed = useRef<string>("");
  live.current = key;
  const list = useRef<FlatList<DoubanItem[]>>(null);
  const current = state.key === key ? state : initial(key);

  const load = useCallback(
    async (next: number, gen: number) => {
      if (!focused || !signedIn || !available || live.current !== key || generation.current !== gen || busy.current === key) return;
      const previous = latest.current.key === key ? latest.current : initial(key);
      const requestKey = catalogRequestKey(gen, next, previous.provider);
      if (completed.current === requestKey) return;
      if (previous.next !== next || !previous.more) return;
      busy.current = key;
      const controller = new AbortController();
      request.current = controller;
      const pending = { ...previous, loading: true, error: false };
      latest.current = pending;
      setState(pending);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          api.getDoubanData(type, tag, PAGE, next, controller.signal, { provider: previous.provider }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(Error("CATALOG_TIMEOUT")), 15000);
          }),
        ]);
        if (controller.signal.aborted || live.current !== key || generation.current !== gen) return;
        const progress = continueSpecialty(appendCatalogPage(previous, next, result, api.isLibreTV, PAGE), channel, api.isLibreTV);
        completed.current = requestKey;
        const updated = { key, ...progress, loading: false, error: false, requests: previous.requests + 1 };
        latest.current = updated;
        setState((prev) => (prev.key === key ? updated : prev));
      } catch {
        if (!controller.signal.aborted && live.current === key && generation.current === gen) {
          const failed = { ...previous, loading: false, error: true };
          latest.current = failed;
          setState(failed);
        }
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        controller.abort();
        if (generation.current === gen && busy.current === key) {
          busy.current = null;
          request.current = null;
        }
      }
    },
    [key, signedIn, type, tag, focused, available, channel]
  );

  useEffect(() => {
    if (!focused || !available) return;
    const gen = ++generation.current;
    busy.current = null;
    const plan = catalogOnFocus(latest.current, key);
    if (plan.reset) {
      const reset = initial(key);
      latest.current = reset;
      setState(reset);
      list.current?.scrollToOffset({ offset: 0, animated: false });
    }
    if (plan.loadAt !== null) void load(plan.loadAt, gen);
    return () => {
      if (generation.current === gen) {
        generation.current++;
        request.current?.abort();
        request.current = null;
        busy.current = null;
      }
    };
  }, [key, load, focused, available]);

  useEffect(() => {
    if (
      focused &&
      signedIn &&
      available &&
      state.key === key &&
      state.more &&
      !state.loading &&
      !state.error &&
      catalogAutoFill(state.items.length, state.noGrowth, state.requests)
    )
      void load(state.next, generation.current);
  }, [focused, signedIn, available, state, key, load]);

  const columns = Math.max(2, Math.floor((width - 96) / TV_POSTER_PITCH));
  const rows = useMemo(
    () => Array.from({ length: Math.ceil(current.items.length / columns) }, (_, i) => current.items.slice(i * columns, (i + 1) * columns)),
    [current.items, columns]
  );
  const showFilterRail = config.state === "valid" && signedIn && available && filterTags.length > 1;
  const emptyGuideCount =
    config.state === "unconfigured"
      ? 1
      : config.state === "validating"
        ? 0
        : config.state === "invalid"
          ? 2
          : !signedIn
            ? 2
            : !available
              ? 1
              : 0;

  const focusRows = useMemo(
    () => [
      { key: "nav", count: nav.count },
      ...(emptyGuideCount > 0
        ? [{ key: "empty-guide", count: emptyGuideCount }]
        : config.state === "validating"
          ? []
          : [
              ...(showFilterRail ? [{ key: "filters", count: filterTags.length }] : []),
              ...rows.map((r, i) => ({ key: "grid" + i, count: r.length })),
              { key: "more", count: available && signedIn && (current.more || current.error) && (current.items.length > 0 || current.error) ? 1 : 0 },
            ]),
    ],
    [nav.count, emptyGuideCount, config.state, showFilterRail, filterTags.length, rows, available, signedIn, current.more, current.error, current.items.length]
  );

  const next = () => {
    const row = latest.current;
    if (row.key === key && row.more && !row.loading && !row.error) void load(row.next, generation.current);
  };

  const endText =
    current.endReason === "limit"
      ? "已到服务分页上限，可通过搜索查找其他影视"
      : current.endReason === "duplicate"
        ? "数据源连续返回重复内容，已停止追加"
        : current.endReason === "empty"
          ? "数据源暂无更多推荐"
          : "当前推荐列表已结束";

  return (
    <View style={styles.screen}>
      <TVFocusScope rows={focusRows}>
        <TVTopNav nav={nav} signedIn={signedIn} />
        <View style={styles.headerRow}>
          <Text style={styles.title}>{feed.label}</Text>
          {showFilterRail && tag !== feed.label ? <Text style={styles.activeTagPill}>{tag}</Text> : null}
          {current.items.length > 0 && <Text style={styles.countBadge}>共 {current.items.length} 部</Text>}
        </View>

        {showFilterRail && (
          <TVFocusRow style={styles.filterWrap}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
              {filterTags.map((filterTag, idx) => {
                const isActive = tag === filterTag;
                return (
                  <TVFocusCell key={filterTag} row="filters" index={idx}>
                    <TVCinematicButton
                      label={filterTag === "top250" ? "豆瓣 Top250" : filterTag}
                      selected={isActive}
                      style={styles.filterPill}
                      onPress={() => {
                        if (!isActive) setSelectedTag(filterTag);
                      }}
                    />
                  </TVFocusCell>
                );
              })}
            </ScrollView>
          </TVFocusRow>
        )}

        {config.state === "unconfigured" ? (
          <TVEmptyStateCard
            focusRowKey="empty-guide"
            title="尚未配置服务器"
            description={getApiConfigErrorMessage(config)}
            actionLabel="前往服务器设置"
            onAction={() => router.push("/settings")}
          />
        ) : config.state === "validating" ? (
          <TVPosterSkeletonGrid columns={columns} rows={2} />
        ) : config.state === "invalid" ? (
          <TVEmptyStateCard
            focusRowKey="empty-guide"
            title="服务器配置验证失败"
            description={getApiConfigErrorMessage(config)}
            actionLabel="重试连接"
            onAction={() => void useSettingsStore.getState().fetchServerConfig()}
            secondaryLabel="服务器设置"
            onSecondary={() => router.push("/settings")}
          />
        ) : !signedIn ? (
          <TVEmptyStateCard
            focusRowKey="empty-guide"
            title="请先登录媒体库"
            description="登录后即可按流派、地区与高分榜单浏览完整高清影视片库。"
            actionLabel="立即登录"
            onAction={() => useAuthStore.getState().showLoginModal()}
            secondaryLabel="服务器设置"
            onSecondary={() => router.push("/settings")}
          />
        ) : !available ? (
          <TVEmptyStateCard
            focusRowKey="empty-guide"
            title="当前服务暂未开放此频道"
            description="可通过全站搜索直接检索你想观看的电影或剧集。"
            actionLabel="前往搜索"
            onAction={() => router.push("/search")}
          />
        ) : current.loading && current.items.length === 0 ? (
          <TVPosterSkeletonGrid columns={columns} rows={2} />
        ) : (
          <FlatList
            key={key}
            ref={list}
            data={rows}
            keyExtractor={(_, i) => String(i)}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.grid}
            removeClippedSubviews={false}
            initialNumToRender={4}
            windowSize={7}
            onEndReached={next}
            onEndReachedThreshold={0.6}
            renderItem={({ item: row, index: r }) => (
              <TVFocusRow style={styles.row}>
                {row.map((item, i) => (
                  <TVFocusCell key={item.id || JSON.stringify([item.title, item.year])} row={"grid" + r} index={i}>
                    <VideoCard
                      api={api}
                      source="douban"
                      id={item.id || item.title}
                      title={item.title}
                      poster={item.poster}
                      year={item.year}
                      rate={item.rate}
                      mediaType={type}
                      doubanId={item.id}
                      onFocus={() => {
                        if (nearCatalogEnd(r, rows.length)) next();
                      }}
                    />
                  </TVFocusCell>
                ))}
              </TVFocusRow>
            )}
            ListEmptyComponent={!current.loading && !current.error ? <Text style={styles.message}>该分类下暂无影视内容</Text> : null}
            ListFooterComponent={
              <View style={styles.footer}>
                {current.loading && current.items.length > 0 && <ActivityIndicator color="#FFFFFF" size="large" />}
                {current.error || (current.more && current.items.length > 0) ? (
                  <TVFocusCell row="more" index={0}>
                    <TVCinematicButton
                      label={current.loading ? "正在加载…" : current.error ? "加载失败 · 重试" : "加载更多影片"}
                      onPress={() => {
                        if (!current.loading) void load(current.next, generation.current);
                      }}
                    />
                  </TVFocusCell>
                ) : current.items.length > 0 ? (
                  <Text style={styles.footerHint}>{endText}</Text>
                ) : null}
              </View>
            }
          />
        )}
      </TVFocusScope>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0B0D13", paddingTop: 22 },
  headerRow: { flexDirection: "row", alignItems: "baseline", gap: 14, marginHorizontal: 52, marginTop: 16, marginBottom: 10 },
  title: { fontSize: 38, lineHeight: 46, fontWeight: "800", color: "#FFFFFF" },
  activeTagPill: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "700",
    color: "#60A5FA",
    backgroundColor: "rgba(96, 165, 250, 0.16)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 3,
    overflow: "hidden",
  },
  countBadge: { fontSize: 20, lineHeight: 26, fontWeight: "600", color: "#8E98AA" },
  filterWrap: { marginBottom: 14 },
  filterScroll: { paddingHorizontal: 52, paddingVertical: 4, gap: 10, alignItems: "center" },
  filterPill: { minHeight: 46, paddingHorizontal: 20, paddingVertical: 8 },
  grid: { paddingHorizontal: 44, paddingBottom: 60 },
  row: { flexDirection: "row", width: "100%", marginBottom: 20 },
  footer: { alignItems: "center", paddingVertical: 28, gap: 14 },
  footerHint: { color: "#8E98AA", fontSize: 20, lineHeight: 28 },
  message: { color: "#CBD5E1", fontSize: 22, lineHeight: 32, paddingHorizontal: 52, paddingVertical: 32 },
});

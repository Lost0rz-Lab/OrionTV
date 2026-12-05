import React, { useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import useAuthStore from "@/stores/authStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useApiConfig, getApiConfigErrorMessage } from "@/hooks/useApiConfig";
import { storageConfig } from "@/services/storageConfig";
import { Favorite, FavoriteManager } from "@/services/storage";
import { api } from "@/services/api";
import VideoCard, { TV_POSTER_PITCH } from "@/components/VideoCard.tv";
import TVCinematicButton from "./TVCinematicButton";
import { TVEmptyStateCard, TVPosterSkeletonGrid } from "./TVCinematicBackground";
import TVTopNav, { useTVNav } from "./TVTopNav";
import { TVFocusScope, TVFocusRow, TVFocusCell } from "./TVFocusScope";

type Item = Favorite & { key: string; source: string; id: string };

export default function TVFavoritesScreen() {
  const router = useRouter();
  const signedIn = useAuthStore((s) => s.isLoggedIn),
    base = useSettingsStore((s) => s.apiBaseUrl),
    config = useApiConfig(),
    focused = useIsFocused(),
    { width } = useWindowDimensions();
  const scope = JSON.stringify([base, storageConfig.scope, signedIn]);
  const nav = useTVNav("favorites", signedIn);
  const [state, setState] = useState<{ scope: string; items: Item[]; loading: boolean; error: boolean }>({
    scope: "",
    items: [],
    loading: true,
    error: false,
  });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!focused || !signedIn) return;
    let live = true;
    setState({ scope, items: [], loading: true, error: false });
    void FavoriteManager.getAll()
      .then((data) => {
        if (!live) return;
        const items = Object.entries(data)
          .flatMap(([key, value]) => {
            const separator = key.indexOf("+");
            if (separator < 1 || separator === key.length - 1) return [];
            return [{ ...value, key, source: key.slice(0, separator), id: key.slice(separator + 1) }];
          })
          .sort((a, b) => (b.save_time || 0) - (a.save_time || 0));
        setState({ scope, items, loading: false, error: false });
      })
      .catch(() => {
        if (live) setState({ scope, items: [], loading: false, error: true });
      });
    return () => {
      live = false;
    };
  }, [scope, focused, signedIn, retry]);

  const current = state.scope === scope ? state : { items: [], loading: true, error: false };
  const cols = Math.max(2, Math.floor((width - 96) / TV_POSTER_PITCH));
  const rows = useMemo(
    () => Array.from({ length: Math.ceil(current.items.length / cols) }, (_, i) => current.items.slice(i * cols, (i + 1) * cols)),
    [current.items, cols]
  );

  const isEmptyConfirmed = config.state === "valid" && signedIn && !current.loading && !current.error && current.items.length === 0;
  const focusRows = useMemo(
    () => [
      { key: "nav", count: nav.count },
      ...(config.state === "unconfigured"
        ? [{ key: "empty-guide", count: 1 }]
        : config.state === "validating"
          ? []
          : config.state === "invalid"
            ? [{ key: "empty-guide", count: 2 }]
            : !signedIn
              ? [{ key: "empty-guide", count: 2 }]
              : isEmptyConfirmed
                ? [{ key: "empty-guide", count: 2 }]
                : [
                    ...rows.map((row, i) => ({ key: "favorites" + i, count: row.length })),
                    { key: "retry", count: current.error ? 1 : 0 },
                  ]),
    ],
    [nav.count, config.state, signedIn, isEmptyConfirmed, rows, current.error]
  );

  return (
    <View style={s.screen}>
      <TVFocusScope rows={focusRows}>
        <TVTopNav nav={nav} signedIn={signedIn} />
        <View style={s.headerRow}>
          <Text style={s.title}>我的收藏</Text>
          {current.items.length > 0 && <Text style={s.countBadge}>{current.items.length} 部影片</Text>}
        </View>
        {config.state === "unconfigured" ? (
          <TVEmptyStateCard
            focusRowKey="empty-guide"
            title="尚未配置服务器"
            description={getApiConfigErrorMessage(config)}
            actionLabel="前往服务器设置"
            onAction={() => router.push("/settings")}
          />
        ) : config.state === "validating" ? (
          <TVPosterSkeletonGrid columns={cols} rows={2} />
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
            title="登录查看云端收藏"
            description="登录后即可跨设备同步你在首页和详情页添加的收藏影片。"
            actionLabel="立即登录"
            onAction={() => useAuthStore.getState().showLoginModal()}
            secondaryLabel="服务器设置"
            onSecondary={() => router.push("/settings")}
          />
        ) : current.loading ? (
          <TVPosterSkeletonGrid columns={cols} rows={2} />
        ) : current.error ? (
          <TVFocusRow style={s.retryRow}>
            <TVFocusCell row="retry" index={0}>
              <TVCinematicButton label="加载失败 · 点击重试" onPress={() => setRetry((n) => n + 1)} />
            </TVFocusCell>
          </TVFocusRow>
        ) : isEmptyConfirmed ? (
          <TVEmptyStateCard
            focusRowKey="empty-guide"
            title="收藏夹还是空的"
            description="在首页巨幕或影片详情页点击「☆ 收藏」，喜欢的电影和剧集都会收纳在这里。"
            actionLabel="去首页逛逛"
            onAction={() => router.navigate("/")}
            secondaryLabel="搜索影片"
            onSecondary={() => router.push("/search")}
          />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={s.grid}
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
            initialNumToRender={4}
            windowSize={7}
            renderItem={({ item: row, index: r }) => (
              <TVFocusRow style={s.row}>
                {row.map((item, i) => (
                  <TVFocusCell key={item.key} row={"favorites" + r} index={i}>
                    <VideoCard
                      api={api}
                      id={item.id}
                      source={item.source}
                      title={item.title}
                      poster={item.cover}
                      year={item.year}
                      sourceName={item.source_name}
                      mediaType={item.mediaType || (item.total_episodes > 1 ? "tv" : undefined)}
                      doubanId={item.doubanId || (item.source === "douban" && /^\d{4,15}$/.test(item.id) ? item.id : undefined)}
                    />
                  </TVFocusCell>
                ))}
              </TVFocusRow>
            )}
          />
        )}
      </TVFocusScope>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0B0D13", paddingTop: 22 },
  headerRow: { flexDirection: "row", alignItems: "baseline", gap: 14, marginHorizontal: 52, marginTop: 18, marginBottom: 14 },
  title: { fontSize: 38, lineHeight: 46, fontWeight: "800", color: "#FFFFFF" },
  countBadge: { fontSize: 20, lineHeight: 26, fontWeight: "600", color: "#8E98AA" },
  retryRow: { paddingHorizontal: 52, paddingVertical: 20, flexDirection: "row" },
  grid: { paddingHorizontal: 44, paddingBottom: 60 },
  row: { flexDirection: "row", width: "100%", marginBottom: 20 },
});

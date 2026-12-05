import React, { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { FlatList, Image, NativeModules, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { useTVDoubanDetail } from "@/hooks/useTVDoubanDetail";
import { normalizedMediaYear } from "@/utils/tvMediaIdentity";

import { api } from "@/services/api";
import { useTVArtwork } from "@/hooks/useTVArtwork";
import TVCinematicBackground, { TVEmptyStateCard, TVPageAmbient, TVPosterSkeletonRow } from "./TVCinematicBackground";
import TVCinematicButton from "./TVCinematicButton";
import { useTVPalette } from "@/hooks/useTVPalette";
import { posterChoice, heroMinHeight } from "@/utils/tvPresentationPolicy";
import { useTVBackdrop } from "@/hooks/useTVBackdrop";
import { channelForFeed, channelFeed } from "@/utils/tvChannels";
import { FavoriteManager } from "@/services/storage";
import { storageConfig } from "@/services/storageConfig";
import { useIsFocused } from "@react-navigation/native";
import useAuthStore from "@/stores/authStore";
import { useSettingsStore } from "@/stores/settingsStore";
import VideoCard from "@/components/VideoCard.tv";
import { TVFocusScope, TVFocusRow, TVFocusCell } from "./TVFocusScope";
import { useTVHomeCatalog } from "@/hooks/useTVHomeCatalog";

import type { RowItem } from "@/stores/homeStore";
import { useApiConfig, getApiConfigErrorMessage } from "@/hooks/useApiConfig";
import TVTopNav, { useTVNav } from "./TVTopNav";
import TVHistoryManager from "./TVHistoryManager";

const RANKED_SHELVES = new Set(["movie-hot", "tv-hot", "movie-high"]);

export default function TVHomeScreen() {
  const router = useRouter(),
    { height } = useWindowDimensions();
  const { definitions, rows, records, more, refreshShelf, refreshRecords, signedIn } = useTVHomeCatalog();
  const screenFocused = useIsFocused();
  const historyScope = JSON.stringify([api.baseURL, storageConfig.scope, storageConfig.getStorageType(), signedIn]);
  const [manageScope, setManageScope] = useState("");
  useEffect(() => {
    setManageScope((previous) => (previous === historyScope ? previous : ""));
  }, [historyScope]);
  const managing = signedIn && manageScope === historyScope;
  const metadataSupported = useSettingsStore((s) => s.serverConfig?.Capabilities?.doubanDetail === true);
  const config = useApiConfig();

  const [heroCategory, setHeroCategory] = useState("movie-hot");
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroOffscreen, setHeroOffscreen] = useState(false);
  const [heroBatch, setHeroBatch] = useState(0);
  const [fixtureProbePassed, setFixtureProbePassed] = useState(false);

  useEffect(() => {
    const fixture = NativeModules.OrionSessionCookies?.homeFixtureBase;
    if (!fixture || !signedIn || !NativeModules.OrionDirectProbe?.sample) return;
    let current = true;
    void NativeModules.OrionDirectProbe.sample(fixture.replace(/\/orion$/, "/direct-fixture/sample.ts"), false)
      .then((sample: any) => {
        if (current && sample.bytes === 196 * 1024 && sample.elapsedMs > 0 && sample.responseMs > 0) setFixtureProbePassed(true);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [signedIn]);

  const [favorited, setFavorited] = useState(false);
  const category = definitions.find((s) => s.key === heroCategory) || definitions[0];
  const heroItems = category ? rows[category.key]?.items : undefined;
  const heroes = useMemo(() => (heroItems || []).filter((item) => item.poster).slice(heroBatch * 10, heroBatch * 10 + 10), [heroItems, heroBatch]);
  const pool = (heroItems || []).filter((item) => item.poster);
  const hero = heroes[heroIndex % Math.max(1, heroes.length)];
  const heroKey = hero ? JSON.stringify([api.sessionScopeKey, storageConfig.scope, hero.mediaType, hero.id]) : "";
  const heroActive = signedIn && screenFocused && !managing && !heroOffscreen;

  const meta = useTVDoubanDetail(hero?.doubanId, hero?.mediaType || "movie", hero?.title || "", hero?.year || "", heroActive);
  const detail = meta?.data;
  const artwork = useTVArtwork({
    type: hero?.mediaType || "movie",
    title: hero?.title || "",
    year: detail?.year || hero?.year || "",
    active: heroActive && !!hero,
  });
  const [failedLogo, setFailedLogo] = useState("");
  const logo = artwork?.logo && failedLogo !== artwork.logo ? artwork.logo : undefined;

  const heroId = hero?.id;
  useEffect(() => {
    let current = true;
    setFavorited(false);
    if (heroId && heroActive)
      void FavoriteManager.isFavorited("douban", heroId)
        .then((value) => {
          if (current) setFavorited(value);
        })
        .catch(() => {});
    return () => {
      current = false;
    };
  }, [heroKey, heroId, heroActive]);

  useEffect(() => {
    if (!screenFocused || managing || heroPaused || heroOffscreen || heroes.length < 2) return;
    const nextHero = heroes[(heroIndex + 1) % heroes.length];
    if (nextHero?.poster) {
      const nextUri = api.getImageProxyUrl(nextHero.poster.replace("/s_ratio_poster/public/", "/m_ratio_poster/public/"));
      if (nextUri && !nextUri.includes("/api/image-proxy")) {
        void Image.prefetch(nextUri).catch(() => {});
      }
    }
    const timer = setInterval(() => setHeroIndex((i) => (i + 1) % heroes.length), 7500);
    return () => clearInterval(timer);
  }, [screenFocused, managing, heroPaused, heroOffscreen, heroes, heroIndex, heroCategory]);

  const handleMainScroll = useCallback((event: any) => {
    const off = event.nativeEvent.contentOffset.y > 280;
    setHeroOffscreen((prev) => (prev === off ? prev : off));
  }, []);

  const cycleCategory = () => {
    if (!definitions.length) return;
    setHeroCategory(definitions[(definitions.findIndex((s) => s.key === category?.key) + 1) % definitions.length].key);
    setHeroIndex(0);
    setHeroBatch(0);
  };
  const nextBatch = () => {
    if (!category) return;
    if (heroes.length > 1 && heroIndex + 1 < heroes.length) {
      setHeroIndex((i) => (i + 1) % heroes.length);
      return;
    }
    if ((heroBatch + 1) * 10 < pool.length) {
      setHeroBatch((b) => b + 1);
      setHeroIndex(0);
      if (rows[category.key]?.more) more(category);
    } else if (rows[category.key]?.more) {
      more(category);
    } else {
      setHeroBatch(0);
      setHeroIndex(0);
      refreshShelf(category);
    }
  };
  const favoriteHero = async () => {
    if (!hero || !signedIn) return;
    const key = heroKey;
    try {
      const result = await FavoriteManager.toggle("douban", hero.id, {
        title: hero.title,
        cover: hero.poster,
        source_name: "豆瓣",
        total_episodes: 0,
        search_title: hero.title,
        year: detail?.year || hero.year || "",
        mediaType: hero.mediaType,
        doubanId: hero.doubanId || hero.id,
      });
      if (key === activeHero.current) setFavorited(result);
    } catch {
      /* retain the last confirmed favorite state */
    }
  };

  const activeHero = useRef(heroKey);
  activeHero.current = heroKey;
  const heroImage = hero ? api.getImageSource(hero.poster.replace("/s_ratio_poster/public/", "/m_ratio_poster/public/")) : undefined;
  const [largeFailed, setLargeFailed] = useState("");
  const [tmdbFailed, setTmdbFailed] = useState("");
  const tmdbPoster = artwork?.poster ? { uri: artwork.poster } : undefined;
  const original = hero ? api.getImageSource(hero.poster) : undefined;
  const displayArt = posterChoice(tmdbPoster, heroImage, original, tmdbFailed === tmdbPoster?.uri, largeFailed === heroKey);
  const onPosterError = () => {
    if (activeHero.current !== heroKey) return;
    if (tmdbPoster && displayArt?.uri === tmdbPoster.uri) setTmdbFailed(tmdbPoster.uri);
    else if (heroImage && displayArt?.uri === heroImage.uri) setLargeFailed(heroKey);
  };
  const backdrop = useTVBackdrop(artwork?.backdrop);
  const { palette, onPalette } = useTVPalette(JSON.stringify([heroKey, backdrop.backdrop, displayArt?.uri]));
  const shelves = useMemo(() => [...definitions].sort((a, b) => (a.key === "tv-hot" ? -1 : b.key === "tv-hot" ? 1 : 0)), [definitions]);
  const showHero = !!hero;
  const showRecords = records.length > 0;
  const nav = useTVNav("home", signedIn);

  const onboardingCount =
    config.state === "unconfigured"
      ? 1
      : config.state === "validating"
        ? 1
        : config.state === "invalid"
          ? 2
          : !signedIn
            ? 2
            : 0;

  // Single unified Hero CTA row: 2 Down presses from TopNav reach Continue Watching directly.
  const focusRows = useMemo(
    () => [
      { key: "nav", count: nav.count },
      ...(onboardingCount > 0
        ? [{ key: "onboarding", count: onboardingCount }]
        : [
            ...(showHero ? [{ key: "hero-actions", count: 5 }] : []),
            ...(showRecords ? [{ key: "resume", count: records.length }] : []),
            ...(signedIn && showRecords ? [{ key: "history-tools", count: 1 }] : []),
            ...shelves.map((s) => ({
              key: s.key,
              count:
                (rows[s.key]?.items.length || 0) +
                (rows[s.key] && (!rows[s.key].loading || rows[s.key].items.length > 0) && (rows[s.key].more || rows[s.key].error) ? 1 : 0),
            })),
          ]),
    ],
    [nav.count, onboardingCount, showHero, showRecords, records.length, signedIn, shelves, rows]
  );

  const open = (item: RowItem) =>
    router.push({
      pathname: "/detail",
      params: {
        q: item.title,
        source: item.source,
        ...(item.source !== "douban"
          ? { id: item.id }
          : { doubanId: item.doubanId || "", mediaType: item.mediaType || "", year: item.year || "", catalogPoster: item.poster }),
      },
    });

  const card = (item: RowItem, index: number, row: string) => (
    <TVFocusCell key={item.source + ":" + item.id} row={row} index={index}>
      <VideoCard
        api={api}
        id={item.id}
        source={item.source}
        title={item.title}
        poster={item.poster}
        rate={item.rate}
        rank={RANKED_SHELVES.has(row) && index < 10 ? index + 1 : undefined}
        year={item.year}
        mediaType={item.mediaType}
        doubanId={item.doubanId}
        variant={row === "resume" ? "continue" : "poster"}
        progress={item.progress}
        playTime={item.play_time}
        episodeIndex={item.episodeIndex}
        totalEpisodes={item.totalEpisodes}
        sourceName={item.sourceName}
        onRecordDeleted={refreshRecords}
      />
    </TVFocusCell>
  );

  const renderShelf = (key: string, title: string, countLabel?: string, items: RowItem[] = [], extra?: React.ReactNode, headerAction?: React.ReactNode) => (
    <View key={key} style={styles.shelf}>
      <View style={styles.shelfHeaderRow}>
        <View style={styles.shelfTitleGroup}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {countLabel ? <Text style={styles.sectionCount}>{countLabel}</Text> : null}
        </View>
        {headerAction}
      </View>
      <TVFocusRow style={styles.shelfGuide}>
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => item.source + ":" + item.id}
          renderItem={({ item, index }) => card(item, index, key)}
          initialNumToRender={7}
          maxToRenderPerBatch={7}
          windowSize={5}
          showsHorizontalScrollIndicator={false}
          removeClippedSubviews={false}
          contentContainerStyle={styles.shelfContent}
          ListFooterComponent={extra ? <>{extra}</> : null}
        />
      </TVFocusRow>
    </View>
  );

  if (managing)
    return (
      <TVHistoryManager
        key={historyScope}
        onClose={() => {
          setManageScope("");
          void refreshRecords();
        }}
      />
    );

  const ratingValue = detail?.rating || hero?.rate;
  const yearValue = detail?.year || hero?.year;
  const genreBadges = (detail?.genres || []).slice(0, 3);
  const useOverlayNav = config.state === "valid" && signedIn;

  return (
    <View style={[styles.screen, !useOverlayNav && styles.screenStaticNav]}>
      {showHero && useOverlayNav && (
        <TVPageAmbient palette={palette} backdrop={backdrop.landscape ? backdrop.backdrop : undefined} poster={displayArt} onPosterError={onPosterError} />
      )}
      <TVFocusScope rows={focusRows}>
        <TVTopNav nav={nav} signedIn={signedIn} overlay={useOverlayNav} scrolled={heroOffscreen} />
        {config.state === "unconfigured" ? (
          <TVEmptyStateCard
            focusRowKey="onboarding"
            title="欢迎使用 OrionTV"
            description={getApiConfigErrorMessage(config)}
            actionLabel="前往服务器设置"
            onAction={() => router.push("/settings")}
          />
        ) : config.state === "validating" ? (
          <TVEmptyStateCard
            focusRowKey="onboarding"
            title="正在验证服务器配置…"
            description="正在与服务器建立连接并同步媒体库能力，请稍候。"
            actionLabel="前往服务器设置"
            onAction={() => router.push("/settings")}
          />
        ) : config.state === "invalid" ? (
          <TVEmptyStateCard
            focusRowKey="onboarding"
            title="服务器配置验证失败"
            description={getApiConfigErrorMessage(config)}
            actionLabel="重试连接"
            onAction={() => void useSettingsStore.getState().fetchServerConfig()}
            secondaryLabel="前往服务器设置"
            onSecondary={() => router.push("/settings")}
          />
        ) : !signedIn ? (
          <TVEmptyStateCard
            focusRowKey="onboarding"
            title="连接 LibreTV 媒体库"
            description="登录后即可同步云端收藏夹、跨端观看进度，并启用本地宽带智能测速选源。"
            actionLabel="立即登录 LibreTV"
            onAction={() => useAuthStore.getState().showLoginModal()}
            secondaryLabel="服务器设置"
            onSecondary={() => router.push("/settings")}
          />
        ) : (
          <View style={styles.contentGuide}>
            <ScrollView
              style={styles.content}
              onScroll={handleMainScroll}
              scrollEventThrottle={64}
              showsVerticalScrollIndicator={false}
              removeClippedSubviews={false}
              contentContainerStyle={[styles.contentPadding, !showHero && { paddingTop: 108 }]}
            >
              {showHero && hero && (
                <View style={[styles.hero, { minHeight: heroMinHeight(height, backdrop.landscape) + 44 }]}>
                  <TVCinematicBackground
                    palette={palette}
                    onPalette={screenFocused && !heroOffscreen ? onPalette : undefined}
                    backdrop={backdrop.backdrop}
                    onBackdropLoad={backdrop.onLoad}
                    onBackdropError={backdrop.onError}
                    poster={displayArt}
                    onPosterError={onPosterError}
                  />
                  <View style={[styles.heroText, !backdrop.landscape && styles.compactText]}>
                    <View style={styles.kickerRow}>
                      <View style={[styles.kickerPill, { borderColor: palette.accent }]}>
                        <Text style={[styles.kicker, { color: palette.accent }]}>精选 · {category?.title || "热门推荐"}</Text>
                      </View>
                      {heroes.length > 1 && (
                        <View style={styles.dots}>
                          {heroes.map((item, index) => (
                            <View key={item.id} style={[styles.dot, index === heroIndex % heroes.length && styles.dotActive]} />
                          ))}
                        </View>
                      )}
                    </View>

                    {logo ? (
                      <Image source={{ uri: logo }} resizeMode="contain" style={styles.heroLogo} onError={() => setFailedLogo(logo)} />
                    ) : (
                      <Text numberOfLines={2} style={[styles.heroTitle, !backdrop.landscape && { fontSize: 50, lineHeight: 60 }]}>
                        {detail?.title || hero.title}
                      </Text>
                    )}

                    <View style={styles.badgeRow}>
                      {ratingValue ? (
                        <View style={styles.ratingBadge}>
                          <Text style={styles.ratingBadgeText}>★ 豆瓣 {ratingValue}</Text>
                        </View>
                      ) : null}
                      {yearValue ? (
                        <View style={styles.metaBadge}>
                          <Text style={styles.metaBadgeText}>{yearValue}</Text>
                        </View>
                      ) : null}
                      {genreBadges.map((genre) => (
                        <View key={genre} style={styles.metaBadge}>
                          <Text style={styles.metaBadgeText}>{genre}</Text>
                        </View>
                      ))}
                      {detail?.ratingCount ? <Text style={styles.ratingCountText}>{detail.ratingCount.toLocaleString()} 人评价</Text> : null}
                    </View>

                    {!!(detail?.directors?.length || detail?.actors?.length) && (
                      <Text numberOfLines={1} style={styles.people}>
                        {[
                          detail?.directors?.length ? "导演：" + detail.directors.slice(0, 2).join(" / ") : null,
                          detail?.actors?.length ? "主演：" + detail.actors.slice(0, 4).join(" / ") : null,
                        ]
                          .filter(Boolean)
                          .join("    ")}
                      </Text>
                    )}

                    <Text numberOfLines={backdrop.landscape ? 3 : 2} style={styles.description}>
                      {detail?.synopsis ||
                        artwork?.synopsis ||
                        (!metadataSupported || !hero.doubanId
                          ? "点击进入查看可用片源与高清直连测速。"
                          : meta?.error
                            ? "豆瓣详情暂不可用，可直接进入搜索播放。"
                            : "正在读取剧情简介…")}
                    </Text>

                    <TVFocusRow style={styles.heroChoices}>
                      <TVFocusCell row="hero-actions" index={0}>
                        <TVCinematicButton
                          primary
                          label="▶ 立即观看"
                          onFocus={() => setHeroPaused(true)}
                          onPress={() => open({ ...hero, year: normalizedMediaYear(hero.year) || normalizedMediaYear(detail?.year) || hero.year })}
                        />
                      </TVFocusCell>
                      <TVFocusCell row="hero-actions" index={1}>
                        <TVCinematicButton
                          selected={favorited}
                          label={favorited ? "★ 已收藏" : "☆ 收藏"}
                          onFocus={() => setHeroPaused(true)}
                          onPress={() => void favoriteHero()}
                        />
                      </TVFocusCell>
                      <TVFocusCell row="hero-actions" index={2}>
                        <TVCinematicButton
                          label={(category?.title || "热门电影") + " ▾"}
                          onFocus={() => setHeroPaused(true)}
                          onPress={cycleCategory}
                        />
                      </TVFocusCell>
                      <TVFocusCell row="hero-actions" index={3}>
                        <TVCinematicButton label="下一部 / 换批" onFocus={() => setHeroPaused(true)} onPress={nextBatch} />
                      </TVFocusCell>
                      <TVFocusCell row="hero-actions" index={4}>
                        <TVCinematicButton
                          label="进入频道 ›"
                          onFocus={() => setHeroPaused(true)}
                          onPress={() => {
                            const feed = channelFeed(channelForFeed(category?.type || "movie", category?.tag));
                            router.push({ pathname: feed.type === "tv" ? "/tv-shows" : "/movies", params: { tag: category?.tag || feed.tag } });
                          }}
                        />
                      </TVFocusCell>
                    </TVFocusRow>
                  </View>
                </View>
              )}

              {showRecords && (
                <>
                  {renderShelf("resume", "继续观看", `${records.length} 部进行中`, records)}
                  <TVFocusRow style={styles.historyToolsRow}>
                    <TVFocusCell row="history-tools" index={0}>
                      <TVCinematicButton label="管理观看历史" onFocus={() => setHeroPaused(false)} onPress={() => setManageScope(historyScope)} />
                    </TVFocusCell>
                  </TVFocusRow>
                </>
              )}

              {shelves.map((s) => {
                const row = rows[s.key];
                const extra =
                  row && (row.more || row.error) ? (
                    <TVFocusCell row={s.key} index={row.items.length}>
                      <TVCinematicButton
                        label={row.loading ? "正在加载…" : row.error ? "加载失败 · 重试" : "加载更多 ›"}
                        onFocus={() => setHeroPaused(false)}
                        onPress={() => more(s)}
                        style={styles.more}
                      />
                    </TVFocusCell>
                  ) : null;
                if (!row || (row.loading && !row.items.length))
                  return (
                    <View key={s.key} style={styles.shelf}>
                      <View style={styles.shelfHeaderRow}>
                        <Text style={styles.sectionTitle}>{s.title}</Text>
                      </View>
                      <TVPosterSkeletonRow count={7} />
                    </View>
                  );
                if (!row.items.length && !row.error && !row.more) return null;
                return renderShelf(s.key, s.title, RANKED_SHELVES.has(s.key) ? "TOP 10 精选" : undefined, row.items, extra);
              })}

              {NativeModules.OrionSessionCookies?.homeFixtureBase &&
                showHero &&
                fixtureProbePassed &&
                !!detail?.synopsis &&
                !!detail?.actors?.length &&
                !!detail?.directors?.length &&
                rows["movie-hot"]?.items.length > 0 &&
                rows["tv-hot"]?.items.length > 0 &&
                rows["movie-high"]?.items.length > 0 && (
                  <View style={{ height: 2 }} onLayout={() => NativeModules.OrionSessionCookies.reportHomeLayout()} />
                )}
              {!shelves.length && !showRecords && <Text style={styles.message}>当前服务器没有可用的推荐分类</Text>}
            </ScrollView>
          </View>
        )}
      </TVFocusScope>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0B0D13" },
  screenStaticNav: { paddingTop: 22 },
  contentGuide: { flex: 1 },
  content: { flex: 1 },
  contentPadding: { paddingBottom: 72 },
  hero: { overflow: "hidden", backgroundColor: "transparent", justifyContent: "flex-end", paddingTop: 108, marginBottom: 18 },
  heroText: { width: "64%", maxWidth: 1120, paddingHorizontal: 56, paddingTop: 24, paddingBottom: 34, justifyContent: "flex-end" },
  compactText: { paddingVertical: 20 },
  kickerRow: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 14 },
  kickerPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(15, 19, 28, 0.68)",
    borderWidth: 1,
  },
  kicker: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  dots: { flexDirection: "row", gap: 6, alignItems: "center" },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.32)" },
  dotActive: { width: 24, backgroundColor: "#FFFFFF" },
  heroLogo: { width: "78%", maxWidth: 540, height: 112, marginBottom: 16 },
  heroTitle: { fontSize: 58, lineHeight: 68, fontWeight: "800", color: "#FFFFFF", marginBottom: 14, letterSpacing: 0.3 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 14 },
  ratingBadge: {
    backgroundColor: "rgba(251, 191, 36, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(251, 191, 36, 0.45)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  ratingBadgeText: { color: "#FBBF24", fontSize: 18, lineHeight: 23, fontWeight: "700" },
  metaBadge: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 5,
  },
  metaBadgeText: { color: "#F1F5F9", fontSize: 18, lineHeight: 23, fontWeight: "600" },
  ratingCountText: { color: "#AEB7C6", fontSize: 18, lineHeight: 23, fontWeight: "500", marginLeft: 4 },
  people: { fontSize: 19, lineHeight: 26, color: "#C5CDD9", marginBottom: 10 },
  description: { fontSize: 22, lineHeight: 32, color: "#E6EAF2", maxWidth: 820, marginBottom: 22 },
  heroChoices: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  historyToolsRow: { paddingHorizontal: 56, marginTop: -8, marginBottom: 20, flexDirection: "row" },
  shelf: { marginBottom: 26 },
  shelfHeaderRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 56, marginBottom: 6 },
  shelfTitleGroup: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  sectionTitle: { fontSize: 30, lineHeight: 38, fontWeight: "700", color: "#F8FAFC" },
  sectionCount: { fontSize: 18, lineHeight: 24, fontWeight: "600", color: "#8E98AA" },
  shelfGuide: { width: "100%" },
  shelfContent: { paddingHorizontal: 46, paddingVertical: 4, alignItems: "center" },
  more: { marginHorizontal: 18, minWidth: 168, height: 120, borderRadius: 20 },
  message: { fontSize: 24, lineHeight: 34, color: "#CBD5E1", padding: 56 },
});

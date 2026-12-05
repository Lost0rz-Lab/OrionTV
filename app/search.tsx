import Toast from "react-native-toast-message";
import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { View, Text, TextInput, StyleSheet, Alert, Keyboard, TouchableOpacity, ScrollView } from "react-native";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import VideoCard from "@/components/VideoCard";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import { api, SearchResult } from "@/services/api";
import useAuthStore from "@/stores/authStore";
import { Search, QrCode, X, Clock, Trash2 } from "lucide-react-native";
import { StyledButton } from "@/components/StyledButton";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { RemoteControlModal } from "@/components/RemoteControlModal";
import { useSettingsStore } from "@/stores/settingsStore";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { Colors } from "@/constants/Colors";
import CustomScrollView from "@/components/CustomScrollView";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";
import TVTopNav, { useTVNav } from "@/components/tv/TVTopNav";
import { TVFocusRow } from "@/components/tv/TVFocusScope";
import { DeviceUtils } from "@/utils/DeviceUtils";
import { groupSearchWorks, SearchWork } from "@/utils/tvSearchWorks";
import { createSelectionHandoff } from "@/services/tvSelectionHandoff";
import {
  readCatalogRelink,
  confirmCatalogRelink,
  resetCatalogRelink,
  readCatalogAssociation,
} from "@/services/tvCatalogAssociation";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("SearchScreen");
const PROGRESS_THROTTLE_MS = 180;

export default function SearchScreen() {
  const { initialQuery, relinkToken } = useLocalSearchParams<{ initialQuery?: string; relinkToken?: string }>();
  const relink = readCatalogRelink(relinkToken);
  const [relinkCandidate, setRelinkCandidate] = useState<SearchResult | null>(null);
  const focused = useIsFocused();
  const base = useSettingsStore((s) => s.apiBaseUrl),
    signedIn = useAuthStore((s) => s.isLoggedIn);
  const sessionKey = api.sessionScopeKey;
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textInputRef = useRef<TextInput>(null);
  const searchController = useRef<AbortController | null>(null);
  const progressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearProgressTimer = useCallback(() => {
    if (progressTimer.current !== null) {
      clearTimeout(progressTimer.current);
      progressTimer.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      clearProgressTimer();
      searchController.current?.abort();
    },
    [clearProgressTimer]
  );

  useEffect(() => {
    if (!focused) {
      clearProgressTimer();
      searchController.current?.abort();
      setLoading(false);
    }
  }, [focused, clearProgressTimer]);

  useEffect(() => {
    clearProgressTimer();
    searchController.current?.abort();
    setResults([]);
    setHistory([]);
    setRelinkCandidate(null);
    setLoading(false);
    setError(null);
  }, [base, signedIn, sessionKey, clearProgressTimer]);

  useEffect(() => {
    if (!focused || !base || (api.isLibreTV && !signedIn)) return;
    let live = true;
    void api
      .getSearchHistory()
      .then((items) => {
        if (live && Array.isArray(items)) {
          setHistory(items.filter((x) => typeof x === "string" && x.trim()).slice(0, 16));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [focused, base, signedIn, sessionKey]);

  const [isInputFocused, setIsInputFocused] = useState(false);
  const {
    showModal: showRemoteModal,
    bindTarget,
    unbindTarget,
    lastMessage,
    messageNonce,
    targetPage,
    clearMessage,
  } = useRemoteControlStore();
  const { remoteInputEnabled } = useSettingsStore();
  const router = useRouter();
  const tvNav = useTVNav("search", signedIn);

  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType, spacing } = responsiveConfig;

  useEffect(() => {
    if (focused && remoteInputEnabled && deviceType !== "mobile") {
      bindTarget("search");
      return () => {
        unbindTarget("search");
      };
    }
    unbindTarget("search");
    return undefined;
  }, [focused, remoteInputEnabled, deviceType, bindTarget, unbindTarget]);

  const persistHistoryTerm = useCallback(
    (term: string) => {
      setHistory((prev) => [term, ...prev.filter((x) => x !== term)].slice(0, 16));
      if (!base || (api.isLibreTV && !signedIn)) return;
      void api
        .addSearchHistory(term)
        .then((updated) => {
          if (Array.isArray(updated)) {
            setHistory(updated.filter((x) => typeof x === "string" && x.trim()).slice(0, 16));
          }
        })
        .catch(() => {});
    },
    [base, signedIn]
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    if (!base || (api.isLibreTV && !signedIn)) return;
    void api.deleteSearchHistory().catch(() => {});
  }, [base, signedIn]);

  const handleSearch = async (searchText?: string) => {
    const term = (typeof searchText === "string" ? searchText : keyword).trim();
    if (!term) {
      Keyboard.dismiss();
      return;
    }
    Keyboard.dismiss();
    clearProgressTimer();
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setResults([]);
    setRelinkCandidate(null);
    setSubmittedQuery(term);
    setLoading(true);
    setError(null);
    persistHistoryTerm(term);

    let firstBatch = true;
    let latestItems: SearchResult[] | null = null;

    try {
      const response = await api.searchVideos(term, controller.signal, (items) => {
        if (controller.signal.aborted || searchController.current !== controller) return;
        if (firstBatch) {
          firstBatch = false;
          setResults(items);
          return;
        }
        latestItems = items;
        if (progressTimer.current === null) {
          progressTimer.current = setTimeout(() => {
            progressTimer.current = null;
            if (!controller.signal.aborted && searchController.current === controller && latestItems) {
              setResults(latestItems);
              latestItems = null;
            }
          }, PROGRESS_THROTTLE_MS);
        }
      });
      clearProgressTimer();
      if (controller.signal.aborted || searchController.current !== controller) return;
      if (response.results.length > 0) {
        setResults(response.results);
        if (response.partial) Toast.show({ type: "info", text1: "部分来源搜索未完成" });
      } else {
        setError(response.partial ? "部分来源不可用，请稍后重试" : "没有找到相关内容");
      }
    } catch (err) {
      clearProgressTimer();
      if (controller.signal.aborted || searchController.current !== controller) return;
      setError("搜索未完整完成，请稍后重试。");
      logger.info("Search failed:", err);
    } finally {
      clearProgressTimer();
      if (searchController.current === controller && !controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (focused && lastMessage && targetPage === "search") {
      logger.debug("Received remote search input", { length: lastMessage.length });
      setKeyword(lastMessage);
      void handleSearch(lastMessage);
      clearMessage();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, lastMessage, messageNonce, targetPage]);

  useEffect(() => {
    if (typeof initialQuery === "string" && initialQuery.trim()) {
      setKeyword(initialQuery);
      void handleSearch(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, relinkToken]);

  const onSearchPress = () => void handleSearch();

  const handleClearInput = () => {
    clearProgressTimer();
    searchController.current?.abort();
    setKeyword("");
    setSubmittedQuery("");
    setResults([]);
    setError(null);
    setLoading(false);
  };

  const handleQrPress = () => {
    if (!remoteInputEnabled) {
      Alert.alert("远程输入未启用", "请先在设置页面中启用远程输入功能", [
        { text: "取消", style: "cancel" },
        { text: "去设置", onPress: () => router.push("/settings") },
      ]);
      return;
    }
    showRemoteModal("search");
  };

  const renderItem = ({ item }: { item: SearchResult; index: number }) => (
    <VideoCard
      id={item.id.toString()}
      source={item.source}
      title={item.title}
      poster={item.poster}
      year={item.year}
      sourceName={item.source_name}
      api={api}
    />
  );

  const grouped = deviceType === "tv" && api.isLibreTV;
  const works = useMemo(() => (grouped ? groupSearchWorks(results, submittedQuery) : []), [grouped, results, submittedQuery]);
  const selecting = grouped && !!relink;
  const chooseRelink = () => {
    if (!relinkToken || !relinkCandidate) return;
    const selected = results.find(
      (x) => x.source === relinkCandidate.source && String(x.id) === String(relinkCandidate.id) && x.title === relinkCandidate.title
    );
    if (!selected?.episodes?.length) {
      setRelinkCandidate(null);
      setError("该候选已不可用，请重新选择");
      return;
    }
    if (confirmCatalogRelink(relinkToken, selected)) router.back();
    else setError("关联请求已失效，请返回影片详情重新操作");
  };

  const renderRelink = ({ item }: { item: SearchResult; index: number }) => (
    <VideoCard
      id={String(item.id)}
      source={item.source}
      title={item.title}
      poster={item.poster}
      year={item.year || "年份未知"}
      sourceName={item.source_name}
      workSummary={
        (relinkCandidate?.source === item.source && String(relinkCandidate.id) === String(item.id) ? "✓ 待确认 · " : "") +
        (item.type_name || "类型未知") +
        " · " +
        (item.episodes?.length ? "可播放" : "暂无片源")
      }
      onWorkSelect={() => setRelinkCandidate(item)}
      api={api}
    />
  );

  const renderWork = ({ item: work }: { item: SearchWork; index: number }) => (
    <VideoCard
      id={String(work.item.id)}
      source={work.item.source}
      title={work.item.title}
      poster={work.item.poster}
      year={work.item.year || "年份未知"}
      mediaType={work.identity?.type}
      searchWork
      createHandoff={() => createSelectionHandoff("search", work.item)}
      workSummary={
        work.identity
          ? (work.identity.type === "movie" ? "电影" : "剧集") + " · " + work.sourceCount + " 个来源"
          : "待确认 · " + (work.item.type_name || work.item.source_name)
      }
      api={api}
    />
  );

  const dynamicStyles = useMemo(() => createResponsiveStyles(deviceType, spacing), [deviceType, spacing]);
  const showDiscoveryIdle = !loading && !error && results.length === 0 && !selecting;

  const renderDiscoveryIdle = () => (
    <ScrollView contentContainerStyle={dynamicStyles.idleWrap} showsVerticalScrollIndicator={false}>
      {deviceType !== "mobile" && (
        <TVFocusRow style={dynamicStyles.qrBannerRow}>
          <View style={dynamicStyles.qrBannerCard}>
            <View style={dynamicStyles.qrBannerInfo}>
              <View style={dynamicStyles.qrIconCircle}>
                <QrCode size={deviceType === "tv" ? 28 : 22} color="#60A5FA" />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={dynamicStyles.qrBannerTitle}>手机扫码极速输入</Text>
                <Text style={dynamicStyles.qrBannerDesc}>
                  免去遥控器逐字母拼写，手机输入片名秒同步至电视并立即检索多源高清线路
                </Text>
              </View>
            </View>
            <StyledButton text="扫码输入" variant="primary" onPress={handleQrPress} />
          </View>
        </TVFocusRow>
      )}

      {history.length > 0 ? (
        <View style={dynamicStyles.historySection}>
          <TVFocusRow style={dynamicStyles.historyHeaderRow}>
            <View style={dynamicStyles.historyTitleCluster}>
              <Clock size={deviceType === "tv" ? 22 : 16} color="#94A3B8" />
              <Text style={dynamicStyles.historyTitle}>最近搜索</Text>
            </View>
            <StyledButton variant="ghost" onPress={handleClearHistory} style={dynamicStyles.clearHistoryBtn}>
              <View style={dynamicStyles.clearHistoryInner}>
                <Trash2 size={deviceType === "tv" ? 18 : 14} color="#94A3B8" />
                <Text style={dynamicStyles.clearHistoryText}>清空记录</Text>
              </View>
            </StyledButton>
          </TVFocusRow>

          <TVFocusRow style={dynamicStyles.historyPillsWrap}>
            {history.map((term) => (
              <StyledButton
                key={term}
                text={term}
                onPress={() => {
                  setKeyword(term);
                  void handleSearch(term);
                }}
                style={dynamicStyles.historyPill}
              />
            ))}
          </TVFocusRow>
        </View>
      ) : (
        <View style={dynamicStyles.emptyHintBox}>
          <Text style={dynamicStyles.emptyHintText}>输入电影、剧集或演员名称，跨站聚合并自动测速优选最佳线路</Text>
        </View>
      )}
    </ScrollView>
  );

  const renderSearchContent = () => (
    <>
      <TVFocusRow style={dynamicStyles.searchContainer}>
        <TouchableOpacity
          activeOpacity={1}
          style={[
            dynamicStyles.inputContainer,
            isInputFocused && {
              borderColor: deviceType === "tv" ? "#FFFFFF" : Colors.dark.primary,
              backgroundColor: deviceType === "tv" ? "rgba(255, 255, 255, 0.14)" : "#2c2c2e",
            },
          ]}
          onPress={() => textInputRef.current?.focus()}
        >
          <Search size={deviceType === "tv" ? 22 : 18} color="#94A3B8" style={dynamicStyles.inlineSearchIcon} />
          <TextInput
            ref={textInputRef}
            style={dynamicStyles.input}
            placeholder="搜索电影、剧集、动漫..."
            placeholderTextColor="#8E98AA"
            value={keyword}
            onChangeText={setKeyword}
            onSubmitEditing={onSearchPress}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            returnKeyType="search"
          />
        </TouchableOpacity>
        {keyword.length > 0 && (
          <StyledButton style={dynamicStyles.clearInputButton} variant="ghost" onPress={handleClearInput}>
            <X size={deviceType === "mobile" ? 18 : 24} color="#CBD5E1" />
          </StyledButton>
        )}
        <StyledButton style={dynamicStyles.searchButton} variant="primary" onPress={onSearchPress}>
          <Search size={deviceType === "mobile" ? 20 : 26} color={deviceType === "tv" ? "#0B0D13" : "white"} />
        </StyledButton>
        {deviceType !== "mobile" && (
          <StyledButton style={dynamicStyles.qrButton} onPress={handleQrPress}>
            <QrCode size={deviceType === "tv" ? 26 : 20} color="white" />
          </StyledButton>
        )}
      </TVFocusRow>

      {selecting && (
        <View style={dynamicStyles.relinkBanner}>
          <ThemedText style={dynamicStyles.relinkTitle}>重新搜索关联 · {relink.title}</ThemedText>
          <ThemedText style={dynamicStyles.statusHint}>逐条显示来源，请核对海报、年份和类型，选中后确认关联。</ThemedText>
          {relinkCandidate && (
            <ThemedText style={dynamicStyles.statusHint}>
              待确认：{relinkCandidate.title} · {relinkCandidate.year || "年份未知"} · {relinkCandidate.type_name || "类型未知"} ·{" "}
              {relinkCandidate.source_name}
            </ThemedText>
          )}
          <TVFocusRow style={{ flexDirection: "row", gap: 16 }}>
            {relinkCandidate && (
              <StyledButton text="确认关联" variant="primary" disabled={!relinkCandidate.episodes?.length} onPress={chooseRelink} />
            )}
            {readCatalogAssociation(relink) && (
              <StyledButton
                text="恢复自动匹配"
                onPress={() => {
                  if (relinkToken && resetCatalogRelink(relinkToken)) router.back();
                }}
              />
            )}
            <StyledButton text="取消" onPress={() => router.back()} />
          </TVFocusRow>
        </View>
      )}
      {((grouped && !selecting && works.length > 0) || (loading && results.length > 0)) && (
        <View style={dynamicStyles.statusRow}>
          {grouped && !selecting && works.length > 0 && (
            <ThemedText style={dynamicStyles.statusHint}>找到 {works.length} 部候选作品 · 请选择影片</ThemedText>
          )}
          {loading && results.length > 0 && <ThemedText style={dynamicStyles.statusLoading}>正在继续检索其他线路…</ThemedText>}
        </View>
      )}
      {error && results.length > 0 && <ThemedText style={dynamicStyles.errorText}>{error}</ThemedText>}

      {loading && results.length === 0 ? (
        <VideoLoadingAnimation showProgressBar title={submittedQuery || keyword} subtitle="正在全站检索高清片源…" />
      ) : error && results.length === 0 ? (
        <View style={[commonStyles.center, { flex: 1, gap: 16 }]}>
          <ThemedText style={dynamicStyles.errorText}>{error}</ThemedText>
          <StyledButton text="重新搜索" onPress={onSearchPress} />
        </View>
      ) : showDiscoveryIdle ? (
        renderDiscoveryIdle()
      ) : (
        <CustomScrollView
          data={selecting ? results : grouped ? works : results}
          renderItem={selecting ? renderRelink : grouped ? renderWork : renderItem}
          keyExtractor={
            selecting
              ? (item: SearchResult) => JSON.stringify([item.source, item.id])
              : grouped
                ? (item: SearchWork) => item.key
                : undefined
          }
          loading={loading && results.length === 0}
          error={results.length ? null : error}
          emptyMessage="输入关键词开始搜索"
        />
      )}
      <RemoteControlModal />
    </>
  );

  if (relinkToken && !relink)
    return (
      <ThemedView style={[commonStyles.safeContainer, commonStyles.center]}>
        <ThemedText>重新关联请求已失效，请返回详情重新操作。</ThemedText>
        <StyledButton text="返回" hasTVPreferredFocus onPress={() => router.back()} />
      </ThemedView>
    );

  const content = (
    <ThemedView style={[commonStyles.container, dynamicStyles.container]}>
      {deviceType === "tv" && <TVTopNav nav={tvNav} signedIn={signedIn} standalone />}
      {renderSearchContent()}
    </ThemedView>
  );

  if (deviceType === "tv") {
    return content;
  }

  return (
    <ResponsiveNavigation>
      <ResponsiveHeader title="搜索" showBackButton />
      {content}
    </ResponsiveNavigation>
  );
}

const createResponsiveStyles = (deviceType: string, spacing: number) => {
  const isMobile = deviceType === "mobile";
  const isTV = deviceType === "tv";
  const minTouchTarget = DeviceUtils.getMinTouchTargetSize();

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isTV ? "#0B0D13" : undefined,
      paddingTop: isTV ? 22 : 0,
      paddingHorizontal: isTV ? 0 : undefined,
    },
    searchContainer: {
      flexDirection: "row",
      paddingHorizontal: isTV ? 52 : spacing,
      marginTop: isTV ? 16 : 0,
      marginBottom: isTV ? 16 : spacing,
      alignItems: "center",
      gap: isTV ? 12 : 6,
      paddingTop: isMobile ? spacing / 2 : 0,
    },
    inputContainer: {
      flex: 1,
      maxWidth: isTV ? 1120 : undefined,
      height: isTV ? 68 : isMobile ? minTouchTarget : 50,
      backgroundColor: isTV ? "rgba(255, 255, 255, 0.08)" : "#2c2c2e",
      borderRadius: isTV ? 20 : 10,
      borderWidth: 2,
      borderColor: isTV ? "rgba(255, 255, 255, 0.12)" : "transparent",
      flexDirection: "row",
      alignItems: "center",
      paddingLeft: isTV ? 22 : 12,
    },
    inlineSearchIcon: {
      marginRight: isTV ? 12 : 8,
    },
    input: {
      flex: 1,
      height: "100%",
      paddingRight: isTV ? 20 : spacing,
      color: "#FFFFFF",
      fontSize: isTV ? 24 : isMobile ? 16 : 18,
    },
    clearInputButton: {
      width: isTV ? 62 : isMobile ? minTouchTarget : 46,
      height: isTV ? 68 : isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: isTV ? 20 : 10,
    },
    searchButton: {
      width: isTV ? 68 : isMobile ? minTouchTarget : 50,
      height: isTV ? 68 : isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: isTV ? 20 : 10,
    },
    qrButton: {
      width: isTV ? 68 : isMobile ? minTouchTarget : 50,
      height: isTV ? 68 : isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: isTV ? 20 : 10,
    },
    idleWrap: {
      paddingHorizontal: isTV ? 52 : spacing,
      paddingTop: isTV ? 12 : 8,
      paddingBottom: 56,
      gap: isTV ? 28 : 18,
    },
    qrBannerRow: {
      width: "100%",
    },
    qrBannerCard: {
      width: "100%",
      maxWidth: isTV ? 1264 : undefined,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 20,
      paddingHorizontal: isTV ? 28 : 18,
      paddingVertical: isTV ? 22 : 16,
      borderRadius: isTV ? 22 : 14,
      backgroundColor: "rgba(255, 255, 255, 0.06)",
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.12)",
    },
    qrBannerInfo: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: isTV ? 18 : 12,
    },
    qrIconCircle: {
      width: isTV ? 56 : 42,
      height: isTV ? 56 : 42,
      borderRadius: 999,
      backgroundColor: "rgba(96, 165, 250, 0.16)",
      borderWidth: 1,
      borderColor: "rgba(96, 165, 250, 0.36)",
      alignItems: "center",
      justifyContent: "center",
    },
    qrBannerTitle: {
      color: "#FFFFFF",
      fontSize: isTV ? 24 : 16,
      lineHeight: isTV ? 30 : 22,
      fontWeight: "700",
    },
    qrBannerDesc: {
      color: "#94A3B8",
      fontSize: isTV ? 18 : 13,
      lineHeight: isTV ? 24 : 18,
    },
    historySection: {
      gap: isTV ? 16 : 10,
      maxWidth: isTV ? 1264 : undefined,
    },
    historyHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    historyTitleCluster: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    historyTitle: {
      color: "#F8FAFC",
      fontSize: isTV ? 26 : 17,
      lineHeight: isTV ? 34 : 24,
      fontWeight: "700",
    },
    clearHistoryBtn: {
      minHeight: isTV ? 44 : 34,
      paddingHorizontal: isTV ? 16 : 10,
      paddingVertical: 6,
    },
    clearHistoryInner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    clearHistoryText: {
      color: "#94A3B8",
      fontSize: isTV ? 17 : 13,
      lineHeight: isTV ? 22 : 18,
      fontWeight: "600",
    },
    historyPillsWrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: isTV ? 12 : 8,
    },
    historyPill: {
      borderRadius: 999,
      paddingHorizontal: isTV ? 22 : 14,
      minHeight: isTV ? 50 : 38,
    },
    emptyHintBox: {
      paddingVertical: isTV ? 48 : 28,
      alignItems: "center",
    },
    emptyHintText: {
      color: "#8E98AA",
      fontSize: isTV ? 21 : 14,
      lineHeight: isTV ? 30 : 20,
      textAlign: "center",
    },
    relinkBanner: {
      marginHorizontal: isTV ? 52 : 24,
      marginBottom: 14,
      padding: 22,
      borderRadius: 18,
      backgroundColor: "rgba(255, 255, 255, 0.07)",
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.12)",
      gap: 12,
    },
    relinkTitle: {
      fontSize: isTV ? 26 : 20,
      lineHeight: isTV ? 34 : 26,
      fontWeight: "700",
      color: "#FFFFFF",
    },
    statusRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: isTV ? 52 : spacing,
      marginBottom: 10,
    },
    statusHint: {
      fontSize: isTV ? 20 : 15,
      lineHeight: isTV ? 28 : 22,
      color: "#AEB7C6",
    },
    statusLoading: {
      fontSize: isTV ? 19 : 14,
      lineHeight: isTV ? 26 : 20,
      color: "#60A5FA",
    },
    errorText: {
      color: "#F87171",
      fontSize: isTV ? 21 : isMobile ? 14 : 16,
      lineHeight: isTV ? 28 : 22,
      textAlign: "center",
    },
  });
};

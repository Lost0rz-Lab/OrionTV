import React, { memo, useState, useEffect, useCallback, useRef, forwardRef } from "react";
import { View, Text, Image, StyleSheet, Pressable, TouchableOpacity, Alert, Animated, Platform } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Star, Play } from "lucide-react-native";
import { PlayRecordManager } from "@/services/storage";
import { storageConfig } from "@/services/storageConfig";
import useAuthStore from "@/stores/authStore";
import { API } from "@/services/api";
import Logger from "@/utils/Logger";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

import { useTVFocusTarget } from "@/components/tv/TVFocusScope";

const logger = Logger.withTag("VideoCardTV");

export const TV_POSTER_WIDTH = 216;
export const TV_POSTER_HEIGHT = 324;
export const TV_POSTER_PITCH = 244;

interface VideoCardProps extends React.ComponentProps<typeof TouchableOpacity> {
  id: string;
  source: string;
  title: string;
  poster: string;
  year?: string;
  rate?: string;
  rank?: number;
  mediaType?: "movie" | "tv";
  doubanId?: string;
  sourceName?: string;
  variant?: "poster" | "continue";
  searchWork?: boolean;
  createHandoff?: () => string;
  onWorkSelect?: () => void;
  workSummary?: string;
  progress?: number;
  playTime?: number;
  episodeIndex?: number;
  totalEpisodes?: number;
  onFocus?: () => void;
  onRecordDeleted?: () => void;
  api: API;
}

const VideoCardInner = forwardRef<View, VideoCardProps>(
  (
    {
      id,
      source,
      title,
      poster,
      year,
      rate,
      rank,
      mediaType,
      doubanId,
      sourceName,
      variant = "poster",
      searchWork,
      createHandoff,
      onWorkSelect,
      workSummary,
      progress,
      episodeIndex,
      totalEpisodes,
      onFocus,
      onRecordDeleted,
      api,
      playTime = 0,
    }: VideoCardProps,
    ref
  ) => {
    const router = useRouter();
    const focusTarget = useTVFocusTarget(ref);
    const [isFocused, setIsFocused] = useState(false);
    const fadeAnim = useRef(new Animated.Value(1)).current;
    const longPressTriggered = useRef(false);
    const scale = useRef(new Animated.Value(1)).current;
    const deviceType = useResponsiveLayout().deviceType;

    const handlePress = () => {
      if (longPressTriggered.current) {
        longPressTriggered.current = false;
        return;
      }
      if (onWorkSelect) {
        onWorkSelect();
        return;
      }
      if (progress !== undefined && episodeIndex !== undefined) {
        router.push({
          pathname: "/play",
          params: { source, id, episodeIndex: episodeIndex - 1, title, position: playTime * 1000 },
        });
      } else {
        router.push({
          pathname: "/detail",
          params: {
            source,
            q: title,
            ...(source !== "douban"
              ? {
                  id,
                  ...(searchWork
                    ? {
                        workSelection: "1",
                        mediaType: mediaType || "",
                        year: year || "",
                        catalogPoster: poster,
                        ...(createHandoff ? { candidateToken: createHandoff() } : {}),
                      }
                    : {}),
                }
              : { doubanId: doubanId || "", mediaType: mediaType || "", year: year || "", catalogPoster: poster }),
          },
        });
      }
    };

    const handleFocus = useCallback(() => {
      setIsFocused(true);
      Animated.spring(scale, {
        toValue: 1.06,
        damping: 17,
        stiffness: 220,
        mass: 0.8,
        useNativeDriver: true,
      }).start();
      onFocus?.();
    }, [scale, onFocus]);

    const handleBlur = useCallback(() => {
      setIsFocused(false);
      Animated.spring(scale, {
        toValue: 1.0,
        damping: 18,
        stiffness: 240,
        mass: 0.8,
        useNativeDriver: true,
      }).start();
    }, [scale]);

    useEffect(() => {
      fadeAnim.setValue(1);
      return () => {
        fadeAnim.stopAnimation();
        scale.stopAnimation();
      };
    }, [fadeAnim, scale]);

    const handleLongPress = () => {
      if (progress === undefined) return;
      longPressTriggered.current = true;
      const base = api.baseURL,
        scope = storageConfig.scope,
        storageType = storageConfig.getStorageType();
      const current = () =>
        useAuthStore.getState().isLoggedIn &&
        api.baseURL === base &&
        storageConfig.scope === scope &&
        storageConfig.getStorageType() === storageType;

      Alert.alert("删除观看记录", `确定要删除"${title}"的观看记录吗？`, [
        { text: "取消", style: "cancel" },
        {
          text: "删除",
          style: "destructive",
          onPress: async () => {
            try {
              if (!current()) throw Error("HISTORY_SCOPE_CHANGED");
              await PlayRecordManager.removeHistory(source, id);
              if (!current()) return;
              if (onRecordDeleted) {
                onRecordDeleted();
              } else if (router.canGoBack()) {
                router.replace("/");
              }
            } catch (error) {
              logger.info("Failed to delete play record:", error);
              Alert.alert("错误", "删除观看记录失败，请重试");
            }
          },
        },
      ]);
    };

    const isContinueWatching = progress !== undefined && progress > 0 && progress < 1;
    const clampedPercent = Math.max(2, Math.min(100, Math.round((progress || 0) * 100)));
    const imageSource = api.getImageSource(poster);

    if (variant === "continue") {
      return (
        <Animated.View style={[styles.wideWrapper, { transform: [{ scale }], opacity: fadeAnim, zIndex: isFocused ? 50 : 1 }]}>
          <Pressable
            {...focusTarget}
            android_ripple={{ color: "transparent" }}
            onPressIn={() => {
              longPressTriggered.current = false;
            }}
            onPress={handlePress}
            onLongPress={handleLongPress}
            onFocus={handleFocus}
            onBlur={handleBlur}
            delayLongPress={900}
            style={[styles.wideCard, isFocused && styles.cardFocused]}
          >
            <Image source={imageSource} resizeMode="cover" style={styles.wideBackdrop} />
            <LinearGradient
              colors={["rgba(14, 18, 28, 0.80)", "rgba(14, 18, 28, 0.93)", "rgba(11, 14, 22, 0.98)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
            <View style={styles.wideInner}>
              <View style={styles.wideThumbWrap}>
                <Image source={imageSource} resizeMode="cover" style={styles.wideThumb} />
              </View>
              <View style={styles.wideMeta}>
                <View style={styles.wideTopBadges}>
                  {sourceName ? (
                    <View style={styles.wideSourcePill}>
                      <Text style={styles.wideSourceText} numberOfLines={1}>
                        {sourceName}
                      </Text>
                    </View>
                  ) : null}
                  {year ? <Text style={styles.wideYearText}>{year}</Text> : null}
                </View>
                <Text numberOfLines={2} style={[styles.wideTitle, isFocused && styles.titleFocused]}>
                  {title}
                </Text>
                <Text numberOfLines={1} style={styles.wideEpisodeText}>
                  {(totalEpisodes || 0) > 1 ? `第 ${episodeIndex} 集 · ` : ""}已观看 {clampedPercent}%
                </Text>
                <View style={[styles.resumeChip, isFocused && styles.resumeChipFocused]}>
                  <Play size={15} color={isFocused ? "#0B0D13" : "#FFFFFF"} fill={isFocused ? "#0B0D13" : "#FFFFFF"} />
                  <Text style={[styles.resumeChipText, isFocused && styles.resumeChipTextFocused]}>继续播放</Text>
                </View>
              </View>
            </View>
            <View style={styles.wideProgressTrack}>
              <View style={[styles.wideProgressFill, { width: `${clampedPercent}%` }]} />
            </View>
          </Pressable>
        </Animated.View>
      );
    }

    const subtitleText =
      workSummary ||
      (isContinueWatching
        ? `${(totalEpisodes || 0) > 1 ? `第 ${episodeIndex} 集 · ` : ""}已看 ${clampedPercent}%`
        : [
            isFocused && rate ? `★ ${rate}` : undefined,
            year,
            mediaType === "movie" ? "电影" : mediaType === "tv" ? "剧集" : undefined,
          ]
            .filter(Boolean)
            .join(" · "));

    const showRank = typeof rank === "number" && rank >= 1 && rank <= 10;
    const isTopThree = showRank && rank! <= 3;

    return (
      <Animated.View style={[styles.wrapper, { transform: [{ scale }], opacity: fadeAnim, zIndex: isFocused ? 50 : 1 }]}>
        <Pressable
          {...focusTarget}
          android_ripple={Platform.isTV || deviceType !== "tv" ? { color: "transparent" } : undefined}
          onPressIn={() => {
            longPressTriggered.current = false;
          }}
          onPress={handlePress}
          onLongPress={handleLongPress}
          onFocus={handleFocus}
          onBlur={handleBlur}
          delayLongPress={900}
          style={styles.pressable}
        >
          <View style={[styles.card, isFocused && styles.cardFocused]}>
            <Image source={imageSource} resizeMode="cover" style={styles.poster} />
            <LinearGradient
              colors={["rgba(0,0,0,0.34)", "rgba(0,0,0,0)", "rgba(0,0,0,0.52)"]}
              locations={[0, 0.35, 1]}
              style={StyleSheet.absoluteFillObject}
            />

            {showRank ? (
              <View style={[styles.rankBadge, isTopThree && styles.rankBadgeGold]}>
                <Text style={[styles.rankTopLabel, isTopThree && styles.rankTopLabelGold]}>TOP</Text>
                <Text style={[styles.rankNumber, isTopThree && styles.rankNumberGold]}>{rank}</Text>
              </View>
            ) : sourceName ? (
              <View style={styles.sourceNameBadge}>
                <Text style={styles.badgeText} numberOfLines={1}>
                  {sourceName}
                </Text>
              </View>
            ) : null}

            {rate ? (
              <View style={styles.ratingContainer}>
                <Star size={14} color="#FBBF24" fill="#FBBF24" />
                <Text style={styles.ratingText}>{rate}</Text>
              </View>
            ) : year ? (
              <View style={styles.yearBadge}>
                <Text style={styles.badgeText}>{year}</Text>
              </View>
            ) : null}

            {isContinueWatching && (
              <View style={styles.progressContainer}>
                <View style={[styles.progressBar, { width: `${clampedPercent}%` }]} />
              </View>
            )}
          </View>

          <View style={styles.infoContainer}>
            <Text numberOfLines={1} style={[styles.title, isFocused && styles.titleFocused]}>
              {title}
            </Text>
            {subtitleText ? (
              <Text numberOfLines={1} style={[styles.subtitle, isFocused && styles.subtitleFocused]}>
                {subtitleText}
              </Text>
            ) : null}
          </View>
        </Pressable>
      </Animated.View>
    );
  }
);

VideoCardInner.displayName = "VideoCard";

const VideoCard = memo(VideoCardInner);
export default VideoCard;

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: 8,
    paddingVertical: 10,
    flexShrink: 0,
  },
  pressable: {
    width: TV_POSTER_WIDTH + 12,
    minHeight: TV_POSTER_HEIGHT + 72,
    justifyContent: "flex-start",
    alignItems: "center",
    overflow: "visible",
  },
  card: {
    marginTop: 4,
    flexShrink: 0,
    width: TV_POSTER_WIDTH,
    height: TV_POSTER_HEIGHT,
    borderRadius: 14,
    backgroundColor: "#1A1E29",
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  cardFocused: {
    borderColor: "#FFFFFF",
    borderWidth: 2.5,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.58,
    shadowRadius: 22,
    elevation: 12,
  },
  poster: {
    width: "100%",
    height: "100%",
  },
  rankBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 3,
    backgroundColor: "rgba(10, 13, 20, 0.84)",
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  rankBadgeGold: {
    backgroundColor: "rgba(20, 16, 10, 0.88)",
    borderColor: "rgba(251, 191, 36, 0.55)",
  },
  rankTopLabel: {
    color: "#94A3B8",
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  rankTopLabelGold: {
    color: "#FBBF24",
  },
  rankNumber: {
    color: "#FFFFFF",
    fontSize: 18,
    lineHeight: 21,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  rankNumberGold: {
    color: "#FDE68A",
  },
  ratingContainer: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(10, 13, 20, 0.80)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  ratingText: {
    color: "#FBBF24",
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "700",
    marginLeft: 4,
  },
  yearBadge: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: "rgba(10, 13, 20, 0.76)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  sourceNameBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    maxWidth: 118,
    backgroundColor: "rgba(10, 13, 20, 0.78)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  badgeText: {
    color: "#F1F5F9",
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "600",
  },
  progressContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 5,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
  },
  progressBar: {
    height: 5,
    backgroundColor: "#60A5FA",
  },
  infoContainer: {
    width: TV_POSTER_WIDTH,
    marginTop: 10,
    alignItems: "flex-start",
    paddingHorizontal: 2,
    gap: 3,
  },
  title: {
    color: "#DCE2EE",
    fontSize: 21,
    lineHeight: 27,
    fontWeight: "600",
  },
  titleFocused: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  subtitle: {
    color: "#8E98AA",
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "500",
  },
  subtitleFocused: {
    color: "#D0D8E5",
  },
  wideWrapper: {
    marginHorizontal: 10,
    paddingVertical: 10,
    flexShrink: 0,
  },
  wideCard: {
    width: 356,
    height: 196,
    borderRadius: 16,
    backgroundColor: "#151924",
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.10)",
    justifyContent: "space-between",
  },
  wideBackdrop: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
    opacity: 0.24,
  },
  wideInner: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 16,
  },
  wideThumbWrap: {
    width: 98,
    height: 148,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#222736",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  wideThumb: {
    width: "100%",
    height: "100%",
  },
  wideMeta: {
    flex: 1,
    height: 148,
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  wideTopBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  wideSourcePill: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    maxWidth: 130,
  },
  wideSourceText: {
    color: "#E2E8F0",
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "600",
  },
  wideYearText: {
    color: "#94A3B8",
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "600",
  },
  wideTitle: {
    color: "#EEF2F8",
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "700",
  },
  wideEpisodeText: {
    color: "#A5B0C2",
    fontSize: 16,
    lineHeight: 21,
    fontWeight: "500",
  },
  resumeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  resumeChipFocused: {
    backgroundColor: "#FFFFFF",
  },
  resumeChipText: {
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "700",
  },
  resumeChipTextFocused: {
    color: "#0B0D13",
  },
  wideProgressTrack: {
    height: 5,
    width: "100%",
    backgroundColor: "rgba(255, 255, 255, 0.20)",
  },
  wideProgressFill: {
    height: 5,
    backgroundColor: "#60A5FA",
  },
});

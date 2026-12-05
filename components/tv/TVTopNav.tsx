import React from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Search, Settings, Tv } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useSettingsStore } from "@/stores/settingsStore";
import { TVChannel } from "@/utils/tvChannels";
import { TVFocusRow, TVFocusCell, useTVFocusTarget } from "./TVFocusScope";

export type TVNavPage = "home" | TVChannel | "favorites" | "search" | "settings" | "live";

export type TVNavItem = {
  label: string;
  icon?: "search" | "settings" | "live";
  selected: boolean;
  action: () => void;
};

export function useTVNav(current: TVNavPage, _signedIn: boolean) {
  const router = useRouter();
  const hasLive = Boolean(useSettingsStore((s) => s.m3uUrl?.trim()));

  const left: TVNavItem[] = [
    { label: "首页", selected: current === "home", action: () => router.navigate("/") },
    { label: "电影", selected: current === "movie", action: () => router.navigate("/movies") },
    { label: "电视剧", selected: current === "tv", action: () => router.navigate({ pathname: "/tv-shows", params: { tag: "热门" } }) },
    { label: "动漫", selected: current === "anime", action: () => router.navigate({ pathname: "/tv-shows", params: { tag: "日本动画" } }) },
    { label: "纪录片", selected: current === "documentary", action: () => router.navigate({ pathname: "/tv-shows", params: { tag: "纪录片" } }) },
    { label: "收藏", selected: current === "favorites", action: () => router.navigate("/favorites") },
  ];

  const right: TVNavItem[] = [
    ...(hasLive ? [{ label: "直播", icon: "live" as const, selected: current === "live", action: () => router.navigate("/live") }] : []),
    { label: "搜索", icon: "search", selected: current === "search", action: () => router.navigate("/search") },
    { label: "设置", icon: "settings", selected: current === "settings", action: () => router.navigate("/settings") },
  ];

  return { left, right, count: left.length + right.length };
}

function renderNavIcon(icon: TVNavItem["icon"], color: string, compact: boolean) {
  const size = compact ? 17 : 19;
  if (icon === "search") return <Search size={size} color={color} strokeWidth={2.4} />;
  if (icon === "settings") return <Settings size={size} color={color} strokeWidth={2.3} />;
  if (icon === "live") return <Tv size={size} color={color} strokeWidth={2.3} />;
  return null;
}

function NavPill({
  item,
  preferred,
  compact,
}: {
  item: TVNavItem;
  preferred: boolean;
  compact: boolean;
}) {
  const target = useTVFocusTarget();
  return (
    <Pressable
      {...target}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      hasTVPreferredFocus={preferred}
      onPress={item.selected ? () => {} : item.action}
      style={({ focused }) => [
        s.pill,
        compact && s.pillCompact,
        item.selected && s.pillSelected,
        focused && s.pillFocused,
      ]}
    >
      {({ focused }) => {
        const textColor = focused ? "#0B0D13" : item.selected ? "#FFFFFF" : "#C8D0DE";
        return (
          <View style={s.pillInner}>
            {renderNavIcon(item.icon, textColor, compact)}
            <Text
              numberOfLines={1}
              style={[
                s.pillText,
                compact && s.pillTextCompact,
                item.selected && s.pillTextSelected,
                focused && s.pillTextFocused,
              ]}
            >
              {item.label}
            </Text>
          </View>
        );
      }}
    </Pressable>
  );
}

export default function TVTopNav({
  nav,
  signedIn,
  standalone = false,
  overlay = false,
  scrolled = false,
}: {
  nav: ReturnType<typeof useTVNav>;
  signedIn: boolean;
  standalone?: boolean;
  overlay?: boolean;
  scrolled?: boolean;
}) {
  const { width } = useWindowDimensions(),
    compact = width < 1560;

  const render = (n: TVNavItem, i: number) => {
    const pill = <NavPill item={n} preferred={!standalone && i === 0 && !signedIn} compact={compact} />;
    return standalone ? (
      <View key={n.label}>{pill}</View>
    ) : (
      <TVFocusCell key={n.label} row="nav" index={i}>
        {pill}
      </TVFocusCell>
    );
  };

  const dockStyle = [s.capsuleDock, overlay && !scrolled && s.capsuleDockOverlay, scrolled && s.capsuleDockScrolled];

  const inner = (
    <>
      {overlay && (
        <LinearGradient
          pointerEvents="none"
          colors={
            scrolled
              ? ["rgba(8, 10, 16, 0.92)", "rgba(8, 10, 16, 0.56)", "rgba(8, 10, 16, 0)"]
              : ["rgba(8, 10, 16, 0.72)", "rgba(8, 10, 16, 0.24)", "rgba(8, 10, 16, 0)"]
          }
          locations={[0, 0.6, 1]}
          style={s.overlayScrim}
        />
      )}
      <View style={s.brandWrap}>
        <View style={s.brandDot} />
        <Text style={[s.brand, compact && { fontSize: 24 }]}>OrionTV</Text>
      </View>
      <View style={dockStyle}>{nav.left.map(render)}</View>
      <View style={dockStyle}>{nav.right.map((n, i) => render(n, nav.left.length + i))}</View>
    </>
  );

  return <TVFocusRow style={[s.nav, compact && s.navCompact, overlay && s.navOverlay]}>{inner}</TVFocusRow>;
}

const s = StyleSheet.create({
  nav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 52,
    paddingVertical: 10,
    zIndex: 30,
  },
  navCompact: {
    paddingHorizontal: 28,
  },
  navOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 24,
    paddingBottom: 18,
  },
  overlayScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 118,
  },
  brandWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 150,
  },
  brandDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#60A5FA",
  },
  brand: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 0.4,
  },
  capsuleDock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(20, 24, 34, 0.80)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  capsuleDockOverlay: {
    backgroundColor: "rgba(15, 19, 28, 0.68)",
    borderColor: "rgba(255, 255, 255, 0.15)",
  },
  capsuleDockScrolled: {
    backgroundColor: "rgba(14, 18, 26, 0.92)",
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  pill: {
    minHeight: 46,
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  pillCompact: {
    paddingHorizontal: 14,
    minHeight: 42,
  },
  pillInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  pillSelected: {
    backgroundColor: "rgba(255, 255, 255, 0.17)",
  },
  pillFocused: {
    backgroundColor: "#FFFFFF",
    transform: [{ scale: 1.05 }],
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
  },
  pillText: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: "600",
    color: "#C8D0DE",
  },
  pillTextCompact: {
    fontSize: 18,
    lineHeight: 22,
  },
  pillTextSelected: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  pillTextFocused: {
    color: "#0B0D13",
    fontWeight: "700",
  },
});

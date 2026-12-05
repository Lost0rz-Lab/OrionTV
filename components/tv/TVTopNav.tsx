import React from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import useAuthStore from "@/stores/authStore";
import { TVChannel } from "@/utils/tvChannels";
import { TVFocusRow, TVFocusCell, useTVFocusTarget } from "./TVFocusScope";

export type TVNavPage = "home" | TVChannel | "favorites" | "search" | "settings";

export function useTVNav(current: TVNavPage, signedIn: boolean) {
  const router = useRouter(),
    logout = useAuthStore((s) => s.logout);
  const left = [
    { label: "首页", selected: current === "home", action: () => router.navigate("/") },
    { label: "电影", selected: current === "movie", action: () => router.navigate("/movies") },
    { label: "电视剧", selected: current === "tv", action: () => router.navigate({ pathname: "/tv-shows", params: { tag: "热门" } }) },
    { label: "动漫", selected: current === "anime", action: () => router.navigate({ pathname: "/tv-shows", params: { tag: "日本动画" } }) },
    { label: "纪录片", selected: current === "documentary", action: () => router.navigate({ pathname: "/tv-shows", params: { tag: "纪录片" } }) },
    { label: "收藏", selected: current === "favorites", action: () => router.navigate("/favorites") },
  ];
  const right = [
    { label: "搜索", selected: current === "search", action: () => router.navigate("/search") },
    { label: "设置", selected: current === "settings", action: () => router.navigate("/settings") },
    ...(signedIn ? [{ label: "退出", selected: false, action: () => void logout() }] : []),
  ];
  return { left, right, count: left.length + right.length };
}

function NavPill({
  label,
  selected,
  preferred,
  compact,
  onPress,
}: {
  label: string;
  selected: boolean;
  preferred: boolean;
  compact: boolean;
  onPress: () => void;
}) {
  const target = useTVFocusTarget();
  return (
    <Pressable
      {...target}
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={preferred}
      onPress={selected ? () => {} : onPress}
      style={({ focused }) => [
        s.pill,
        compact && s.pillCompact,
        selected && s.pillSelected,
        focused && s.pillFocused,
      ]}
    >
      {({ focused }) => (
        <Text
          numberOfLines={1}
          style={[
            s.pillText,
            compact && s.pillTextCompact,
            selected && s.pillTextSelected,
            focused && s.pillTextFocused,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export default function TVTopNav({
  nav,
  signedIn,
  standalone = false,
}: {
  nav: ReturnType<typeof useTVNav>;
  signedIn: boolean;
  standalone?: boolean;
}) {
  const { width } = useWindowDimensions(),
    compact = width < 1560;
  const render = (n: (typeof nav.left)[number], i: number) => {
    const pill = (
      <NavPill
        label={n.label}
        selected={n.selected}
        preferred={!standalone && i === 0 && !signedIn}
        compact={compact}
        onPress={n.action}
      />
    );
    return standalone ? (
      <View key={n.label}>{pill}</View>
    ) : (
      <TVFocusCell key={n.label} row="nav" index={i}>
        {pill}
      </TVFocusCell>
    );
  };

  const inner = (
    <>
      <View style={s.brandWrap}>
        <View style={s.brandDot} />
        <Text style={[s.brand, compact && { fontSize: 24 }]}>OrionTV</Text>
      </View>
      <View style={s.capsuleDock}>{nav.left.map(render)}</View>
      <View style={s.capsuleDock}>{nav.right.map((n, i) => render(n, nav.left.length + i))}</View>
    </>
  );

  return standalone ? (
    <View style={[s.nav, compact && s.navCompact]}>{inner}</View>
  ) : (
    <TVFocusRow style={[s.nav, compact && s.navCompact]}>{inner}</TVFocusRow>
  );
}

const s = StyleSheet.create({
  nav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 52,
    paddingVertical: 10,
    zIndex: 20,
  },
  navCompact: {
    paddingHorizontal: 28,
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
    backgroundColor: "rgba(20, 24, 34, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.11)",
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
  pillSelected: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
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

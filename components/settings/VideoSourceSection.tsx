import React, { useState, useCallback, useEffect } from "react";
import { StyleSheet, Switch, View, Pressable, Platform } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { SettingsSection } from "./SettingsSection";
import { useSettingsStore } from "@/stores/settingsStore";
import useSourceStore, { useSources } from "@/stores/sourceStore";
import { api, ApiSite } from "@/services/api";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import { tvSettingsLayout as tv } from "@/utils/tvSettingsLayout";

interface VideoSourceSectionProps {
  onChanged: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

export const VideoSourceSection: React.FC<VideoSourceSectionProps> = ({ onChanged, onFocus, onBlur }) => {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [remoteSites, setRemoteSites] = useState<ApiSite[]>([]);
  const { videoSource, apiBaseUrl } = useSettingsStore();
  const detailResources = useSources();
  const { toggleResourceEnabled } = useSourceStore();

  useEffect(() => {
    if (!apiBaseUrl || api.isLibreTV) {
      setRemoteSites([]);
      return;
    }
    const controller = new AbortController();
    void api
      .getResources(controller.signal)
      .then((list) => {
        if (Array.isArray(list) && !controller.signal.aborted) {
          setRemoteSites(list);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [apiBaseUrl]);

  const resources = React.useMemo(() => {
    const map = new Map<string, { source: string; source_name: string }>();
    for (const s of remoteSites) {
      if (s?.key) map.set(s.key, { source: s.key, source_name: s.name || s.key });
    }
    for (const r of detailResources) {
      if (r?.source) map.set(r.source, { source: r.source, source_name: r.source_name || r.source });
    }
    for (const key of Object.keys(videoSource.sources || {})) {
      if (!map.has(key)) map.set(key, { source: key, source_name: key });
    }
    return Array.from(map.values());
  }, [remoteSites, detailResources, videoSource.sources]);

  const knownKeys = React.useMemo(() => resources.map((r) => r.source), [resources]);

  const handleToggle = useCallback(
    (resourceKey: string) => {
      toggleResourceEnabled(resourceKey, knownKeys);
      onChanged();
    },
    [onChanged, toggleResourceEnabled, knownKeys]
  );

  if (resources.length === 0) {
    return null;
  }

  const tvOS = Platform.OS === "ios" && Platform.isTV;

  return (
    <SettingsSection onFocus={onFocus} onBlur={onBlur}>
      <ThemedText style={[styles.sectionTitle, isNativeTV && { fontSize: tv.title, lineHeight: 38 }]}>播放源配置</ThemedText>
      <View style={styles.grid}>
        {resources.map((item) => {
          const isEnabled = videoSource.enabledAll || Boolean(videoSource.sources[item.source]);
          const isFocused = focusedKey === item.source;
          return (
            <Pressable
              key={item.source}
              onPress={() => handleToggle(item.source)}
              onFocus={() => {
                setFocusedKey(item.source);
                onFocus?.();
              }}
              onBlur={() => {
                setFocusedKey((prev) => (prev === item.source ? null : prev));
                onBlur?.();
              }}
              style={[styles.resourcePressable, isFocused && styles.resourceFocused]}
            >
              <ThemedText numberOfLines={1} style={[styles.resourceName, isNativeTV && { fontSize: 20 }]}>
                {item.source_name}
              </ThemedText>
              {tvOS ? (
                <View style={[styles.tvPill, isEnabled ? styles.tvPillOn : styles.tvPillOff]}>
                  <ThemedText style={styles.tvPillText}>{isEnabled ? "启用" : "停用"}</ThemedText>
                </View>
              ) : (
                <Switch
                  value={isEnabled}
                  onValueChange={() => handleToggle(item.source)}
                  trackColor={{ false: "#767577", true: "#007AFF" }}
                  thumbColor={isEnabled ? "#ffffff" : "#f4f3f4"}
                  pointerEvents="none"
                />
              )}
            </Pressable>
          );
        })}
      </View>
    </SettingsSection>
  );
};

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    marginBottom: 16,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  resourcePressable: {
    width: "31%",
    minWidth: 200,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 18,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderRadius: 14,
    minHeight: 60,
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  resourceFocused: {
    backgroundColor: "rgba(255, 255, 255, 0.18)",
    borderColor: "#FFFFFF",
  },
  resourceName: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
    flex: 1,
    marginRight: 8,
  },
  tvPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  tvPillOn: {
    backgroundColor: "rgba(52, 211, 153, 0.24)",
  },
  tvPillOff: {
    backgroundColor: "rgba(148, 163, 184, 0.22)",
  },
  tvPillText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});

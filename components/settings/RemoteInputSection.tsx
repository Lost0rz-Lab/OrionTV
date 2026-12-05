import React, { useCallback } from "react";
import { View, Switch, StyleSheet, Pressable, Animated, Platform } from "react-native";
import { useTVEventHandler } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { StyledButton } from "@/components/StyledButton";
import { SettingsSection } from "./SettingsSection";
import { useSettingsStore } from "@/stores/settingsStore";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { useButtonAnimation } from "@/hooks/useAnimation";
import { Colors } from "@/constants/Colors";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import { tvSettingsLayout as tv } from "@/utils/tvSettingsLayout";

interface RemoteInputSectionProps {
  onChanged: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onPress?: () => void;
}

export const RemoteInputSection: React.FC<RemoteInputSectionProps> = ({ onChanged, onFocus, onBlur }) => {
  const { remoteInputEnabled, setRemoteInputEnabled } = useSettingsStore();
  const { isServerRunning, serverUrl, pairingCode, refreshPairing, error } = useRemoteControlStore();
  const [isFocused, setIsFocused] = React.useState(false);
  const animationStyle = useButtonAnimation(isFocused, isNativeTV ? 1.02 : 1.2);
  const deviceType = useResponsiveLayout().deviceType;

  const handleToggle = useCallback(
    (enabled: boolean) => {
      setRemoteInputEnabled(enabled);
      onChanged();
    },
    [setRemoteInputEnabled, onChanged]
  );

  const handleSectionFocus = () => {
    setIsFocused(true);
    onFocus?.();
  };

  const handleSectionBlur = () => {
    setIsFocused(false);
    onBlur?.();
  };

  const handlePress = () => {
    handleToggle(!remoteInputEnabled);
  };

  const handleTVEvent = React.useCallback(
    (event: any) => {
      if (!isNativeTV && isFocused && event.eventType === "select") {
        handleToggle(!remoteInputEnabled);
      }
    },
    [isFocused, remoteInputEnabled, handleToggle]
  );

  useTVEventHandler(handleTVEvent);

  const SettingRow = isNativeTV ? View : Pressable;
  return (
    <SettingsSection
      focusable
      onFocus={handleSectionFocus}
      onBlur={handleSectionBlur}
      onPress={isNativeTV || (!Platform.isTV && deviceType === "tv") ? handlePress : undefined}
    >
      <SettingRow style={styles.settingItem} {...(!isNativeTV ? { onFocus: handleSectionFocus, onBlur: handleSectionBlur } : {})}>
        <View style={styles.settingInfo}>
          <ThemedText style={styles.settingName}>启用远程输入</ThemedText>
        </View>
        <Animated.View style={animationStyle}>
          {Platform.OS === "ios" && Platform.isTV ? (
            <View
              style={[
                styles.tvStatusBadge,
                remoteInputEnabled && styles.tvStatusBadgeActive,
                isFocused && styles.tvStatusBadgeFocused,
              ]}
            >
              <ThemedText style={[styles.statusValue, isFocused && { color: "#0B0D13", fontWeight: "700" }]}>
                {remoteInputEnabled ? "已启用" : "已停用"}
              </ThemedText>
            </View>
          ) : (
            <Switch
              value={remoteInputEnabled}
              onValueChange={() => {}}
              trackColor={{ false: "#767577", true: Colors.dark.primary }}
              thumbColor={remoteInputEnabled ? "#ffffff" : "#f4f3f4"}
              pointerEvents="none"
            />
          )}
        </Animated.View>
      </SettingRow>

      {remoteInputEnabled && (
        <View style={styles.statusContainer}>
          <View style={styles.statusItem}>
            <ThemedText style={styles.statusLabel}>服务状态：</ThemedText>
            <ThemedText style={[styles.statusValue, { color: isServerRunning ? "#34D399" : "#F87171" }]}>
              {isServerRunning ? "● 运行中" : "● 已停止"}
            </ThemedText>
          </View>

          {serverUrl && (
            <View style={styles.statusItem}>
              <ThemedText style={styles.statusLabel}>访问地址：</ThemedText>
              <ThemedText style={styles.statusValue}>{serverUrl}</ThemedText>
            </View>
          )}

          {isServerRunning && (
            <View style={styles.statusItem}>
              <ThemedText style={styles.statusLabel}>一次性配对码：</ThemedText>
              <ThemedText style={styles.statusValue}>
                {pairingCode ? `${pairingCode}（5 分钟内单次有效，离开本页失效）` : "已使用或已过期，请刷新"}
              </ThemedText>
            </View>
          )}

          {isServerRunning && (
            <View style={styles.actionButtons}>
              <StyledButton text="刷新配对码" onPress={() => refreshPairing()} style={styles.actionButton} />
            </View>
          )}

          {error && (
            <View style={styles.statusItem}>
              <ThemedText style={styles.statusLabel}>错误：</ThemedText>
              <ThemedText style={[styles.statusValue, { color: "#FF6B6B" }]}>{error}</ThemedText>
            </View>
          )}
        </View>
      )}
    </SettingsSection>
  );
};

const styles = StyleSheet.create({
  settingItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
  },
  settingInfo: {
    flex: 1,
  },
  tvStatusBadge: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  tvStatusBadgeActive: {
    backgroundColor: "rgba(52,211,153,0.18)",
    borderColor: "rgba(52,211,153,0.45)",
  },
  tvStatusBadgeFocused: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
  },
  settingName: {
    fontSize: isNativeTV ? tv.title : 16,
    ...(isNativeTV ? { lineHeight: 38 } : {}),
    fontWeight: "bold",
    marginBottom: 4,
  },
  statusContainer: {
    marginTop: 16,
    padding: 18,
    backgroundColor: isNativeTV ? "rgba(0,0,0,0.28)" : "#2a2a2c",
    borderRadius: 14,
  },
  statusItem: {
    flexDirection: "row",
    marginBottom: 8,
  },
  statusLabel: {
    fontSize: isNativeTV ? tv.body : 14,
    ...(isNativeTV ? { lineHeight: 32 } : {}),
    color: "#ccc",
    minWidth: isNativeTV ? 160 : 85,
  },
  statusValue: {
    fontSize: isNativeTV ? tv.body : 14,
    ...(isNativeTV ? { lineHeight: 32 } : {}),
    flex: 1,
  },
  actionButtons: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  actionButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 20,
  },
});

import React, { useState } from "react";
import { StyleSheet, Pressable, Platform } from "react-native";
import { ThemedView } from "@/components/ThemedView";
import { Colors } from "@/constants/Colors";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import { tvSettingsLayout as tv } from "@/utils/tvSettingsLayout";

interface SettingsSectionProps {
  children: React.ReactNode;
  onFocus?: () => void;
  onBlur?: () => void;
  onPress?: () => void;
  focusable?: boolean;
}

export const SettingsSection: React.FC<SettingsSectionProps> = ({ children, onFocus, onBlur, onPress, focusable = false }) => {
  const [isFocused, setIsFocused] = useState(false);
  const deviceType = useResponsiveLayout().deviceType;

  const handleFocus = () => {
    setIsFocused(true);
    onFocus?.();
  };

  const handleBlur = () => {
    setIsFocused(false);
    onBlur?.();
  };

  const handlePress = () => {
    onPress?.();
  };

  if (!focusable) {
    return <ThemedView style={styles.section}>{children}</ThemedView>;
  }

  return (
    <ThemedView style={[styles.section, isFocused && styles.sectionFocused]}>
      <Pressable
        focusable
        android_ripple={Platform.isTV || deviceType !== "tv" ? { color: "transparent" } : { color: Colors.dark.link }}
        style={styles.sectionPressable}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onPress={handlePress}
      >
        {children}
      </Pressable>
    </ThemedView>
  );
};

const styles = StyleSheet.create({
  section: {
    padding: isNativeTV ? tv.sectionPadding : 20,
    marginBottom: isNativeTV ? tv.sectionGap : 16,
    borderRadius: isNativeTV ? 20 : 12,
    borderWidth: 1.5,
    borderColor: isNativeTV ? "rgba(255, 255, 255, 0.10)" : "#333",
    backgroundColor: isNativeTV ? "rgba(255, 255, 255, 0.05)" : undefined,
  },
  sectionFocused: {
    borderColor: isNativeTV ? "#FFFFFF" : Colors.dark.primary,
    backgroundColor: isNativeTV ? "rgba(255, 255, 255, 0.11)" : "#007AFF10",
  },
  sectionPressable: {
    width: "100%",
  },
});

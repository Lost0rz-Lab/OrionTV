import React from "react";
import { Pressable, StyleSheet, Text, ViewStyle, StyleProp } from "react-native";
import { useTVFocusTarget } from "./TVFocusScope";

export default function TVCinematicButton({
  label,
  onPress,
  primary = false,
  selected = false,
  preferred = false,
  disabled = false,
  style,
  children,
  onFocus,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  selected?: boolean;
  preferred?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  onFocus?: () => void;
}) {
  const target = useTVFocusTarget();
  return (
    <Pressable
      {...target}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hasTVPreferredFocus={preferred && !disabled}
      onPress={onPress}
      onFocus={onFocus}
      style={({ focused }) => [
        s.button,
        primary && s.primary,
        selected && s.selected,
        style,
        focused && (children ? s.cardFocused : s.focused),
        disabled && s.disabled,
      ]}
    >
      {({ focused }) =>
        children || (
          <Text numberOfLines={1} style={[s.text, selected && s.selectedText, (focused || primary) && s.dark]}>
            {label}
          </Text>
        )
      }
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: {
    minHeight: 54,
    minWidth: 108,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "rgba(255, 255, 255, 0.11)",
    alignItems: "center",
    justifyContent: "center",
  },
  primary: {
    backgroundColor: "#F5F7FA",
    borderColor: "#FFFFFF",
  },
  selected: {
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    borderColor: "rgba(255, 255, 255, 0.52)",
  },
  focused: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
    transform: [{ scale: 1.05 }],
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
  },
  cardFocused: {
    borderColor: "#FFFFFF",
    backgroundColor: "rgba(255, 255, 255, 0.20)",
    transform: [{ scale: 1.04 }],
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
  },
  disabled: {
    opacity: 0.38,
  },
  text: {
    color: "#EEF1F7",
    fontSize: 21,
    lineHeight: 28,
    fontWeight: "600",
  },
  selectedText: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  dark: {
    color: "#0B0D13",
    fontWeight: "700",
  },
});

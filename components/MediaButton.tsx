import React, { ComponentProps, memo, useState } from "react";
import { StyledButton } from "./StyledButton";
import { StyleSheet, View, Text, Pressable } from "react-native";
import { isNativeTV } from "@/components/tv/TVFocusGate";
import { useTVFocusTarget } from "@/components/tv/TVFocusScope";

type StyledButtonProps = ComponentProps<typeof StyledButton> & {
  timeLabel?: string;
  label?: string;
};

const MediaButtonInner = ({ timeLabel, label, children, disabled, onFocus, onBlur, style, ...props }: StyledButtonProps) => {
  const target = useTVFocusTarget();
  const [focusedState, setFocusedState] = useState(false);

  if (isNativeTV) {
    const iconElement = React.isValidElement(children)
      ? React.cloneElement(children as React.ReactElement<any>, {
          color: disabled ? "#525B6C" : focusedState ? "#0B0D13" : "#F8FAFC",
          size: 26,
        })
      : children;

    return (
      <Pressable
        {...target}
        {...props}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        onFocus={(e) => {
          setFocusedState(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocusedState(false);
          onBlur?.(e);
        }}
        style={({ focused }) => [
          styles.tvPill,
          focused && styles.tvPillFocused,
          disabled && styles.tvPillDisabled,
          style,
        ]}
      >
        {({ focused }) => (
          <View style={styles.tvRow}>
            {iconElement}
            <Text style={[styles.tvLabel, focused && styles.tvLabelFocused, disabled && styles.tvLabelDisabled]}>
              {label}
              {timeLabel ? ` · ${timeLabel}` : ""}
            </Text>
          </View>
        )}
      </Pressable>
    );
  }

  return (
    <View>
      <StyledButton
        {...props}
        disabled={disabled}
        onFocus={onFocus}
        onBlur={onBlur}
        accessibilityLabel={label}
        style={[styles.mediaControlButton, style]}
        variant="ghost"
      >
        {children}
      </StyledButton>
      {timeLabel ? <Text style={styles.timeLabel}>{timeLabel}</Text> : null}
    </View>
  );
};

export const MediaButton = memo(MediaButtonInner);
MediaButton.displayName = "MediaButton";

const styles = StyleSheet.create({
  mediaControlButton: {
    padding: 12,
    minWidth: 80,
  },
  tvPill: {
    minHeight: 54,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  tvPillFocused: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
    transform: [{ scale: 1.05 }],
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
  },
  tvPillDisabled: {
    opacity: 0.38,
  },
  tvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  tvLabel: {
    fontSize: 20,
    lineHeight: 26,
    color: "#F1F5F9",
    fontWeight: "600",
  },
  tvLabelFocused: {
    color: "#0B0D13",
    fontWeight: "700",
  },
  tvLabelDisabled: {
    color: "#64748B",
  },
  timeLabel: {
    position: "absolute",
    top: 14,
    right: 12,
    color: "white",
    fontSize: 10,
    fontWeight: "bold",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 4,
    borderRadius: 3,
  },
});

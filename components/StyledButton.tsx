import React, { forwardRef } from "react";
import { Animated, Pressable, StyleSheet, StyleProp, ViewStyle, PressableProps, TextStyle, View, Platform } from "react-native";
import { ThemedText } from "./ThemedText";
import { Colors } from "@/constants/Colors";
import { useButtonAnimation } from "@/hooks/useAnimation";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

import { useTVFocusTarget } from "@/components/tv/TVFocusScope";

interface StyledButtonProps extends PressableProps {
  children?: React.ReactNode;
  text?: string;
  variant?: "default" | "primary" | "ghost";
  isSelected?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export const StyledButton = forwardRef<View, StyledButtonProps>(
  ({ children, text, variant = "default", isSelected = false, style, textStyle, ...rest }, ref) => {
    const focusTarget = useTVFocusTarget(ref);
    const { onFocus, onBlur, ...buttonProps } = rest;
    const colors = Colors.dark;
    const [isFocused, setIsFocused] = React.useState(false);
    const isTV = Platform.isTV;
    const animationStyle = useButtonAnimation(isFocused, isTV ? 1.04 : 1.1);
    const deviceType = useResponsiveLayout().deviceType;

    if (isTV) {
      const invertTextOnFocus = Boolean(text);
      return (
        <Animated.View style={[animationStyle, style]}>
          <Pressable
            android_ripple={{ color: "transparent" }}
            {...focusTarget}
            onFocus={(event) => {
              setIsFocused(true);
              onFocus?.(event);
            }}
            onBlur={(event) => {
              setIsFocused(false);
              onBlur?.(event);
            }}
            style={({ focused }) => [
              tvStyles.button,
              variant === "ghost" && tvStyles.ghostButton,
              variant === "primary" && tvStyles.primaryButton,
              isSelected && tvStyles.selectedButton,
              focused && (invertTextOnFocus ? tvStyles.focusedSolidButton : tvStyles.focusedGlassButton),
            ]}
            {...buttonProps}
          >
            {({ focused }) =>
              text ? (
                <ThemedText
                  style={[
                    tvStyles.text,
                    variant === "primary" && tvStyles.primaryText,
                    isSelected && tvStyles.selectedText,
                    textStyle,
                    focused && tvStyles.focusedText,
                  ]}
                >
                  {text}
                </ThemedText>
              ) : (
                children
              )
            }
          </Pressable>
        </Animated.View>
      );
    }

    const variantStyles = {
      default: StyleSheet.create({
        button: {
          backgroundColor: colors.border,
        },
        text: {
          color: colors.text,
        },
        selectedButton: {
          backgroundColor: colors.primary,
        },
        focusedButton: {
          borderColor: colors.primary,
        },
        selectedText: {
          color: Colors.dark.text,
        },
      }),
      primary: StyleSheet.create({
        button: {
          backgroundColor: colors.primary,
        },
        text: {
          color: colors.text,
        },
        focusedButton: {
          backgroundColor: colors.primary,
          borderColor: colors.background,
        },
        selectedButton: {
          backgroundColor: colors.primary,
        },
        selectedText: {
          color: colors.link,
        },
      }),
      ghost: StyleSheet.create({
        button: {
          backgroundColor: "transparent",
        },
        text: {
          color: colors.text,
        },
        focusedButton: {
          backgroundColor: "rgba(119, 119, 119, 0.2)",
          borderColor: colors.primary,
        },
        selectedButton: {},
        selectedText: {},
      }),
    };

    return (
      <Animated.View style={[animationStyle, style]}>
        <Pressable
          android_ripple={deviceType !== "tv" ? { color: "transparent" } : { color: Colors.dark.link }}
          {...focusTarget}
          onFocus={(event) => {
            setIsFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            onBlur?.(event);
          }}
          style={({ focused }) => [
            mobileStyles.button,
            variantStyles[variant].button,
            isSelected && (variantStyles[variant].selectedButton ?? mobileStyles.selectedButton),
            focused && (variantStyles[variant].focusedButton ?? mobileStyles.focusedButton),
          ]}
          {...buttonProps}
        >
          {text ? (
            <ThemedText
              style={[
                mobileStyles.text,
                variantStyles[variant].text,
                isSelected && (variantStyles[variant].selectedText ?? mobileStyles.selectedText),
                textStyle,
              ]}
            >
              {text}
            </ThemedText>
          ) : (
            children
          )}
        </Pressable>
      </Animated.View>
    );
  }
);

StyledButton.displayName = "StyledButton";

const tvStyles = StyleSheet.create({
  button: {
    minHeight: 52,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "rgba(255, 255, 255, 0.09)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  ghostButton: {
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderColor: "transparent",
  },
  primaryButton: {
    backgroundColor: "rgba(244, 246, 250, 0.92)",
    borderColor: "rgba(255, 255, 255, 0.95)",
  },
  selectedButton: {
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    borderColor: "rgba(255, 255, 255, 0.48)",
  },
  focusedSolidButton: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 8,
  },
  focusedGlassButton: {
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    borderColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 8,
  },
  text: {
    fontSize: 21,
    lineHeight: 28,
    fontWeight: "600",
    color: "#F1F3F9",
  },
  primaryText: {
    color: "#0B0D13",
    fontWeight: "700",
  },
  selectedText: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  focusedText: {
    color: "#0B0D13",
    fontWeight: "700",
  },
});

const mobileStyles = StyleSheet.create({
  button: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  focusedButton: {
    backgroundColor: Colors.dark.link,
    borderColor: Colors.dark.background,
    elevation: 5,
    shadowColor: Colors.dark.link,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 15,
  },
  selectedButton: {
    backgroundColor: Colors.dark.tint,
  },
  text: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "500",
    color: Colors.dark.text,
  },
  selectedText: {
    color: Colors.dark.text,
  },
});

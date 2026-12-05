import React, { useState, useRef, useImperativeHandle, forwardRef } from "react";
import { View, TextInput, StyleSheet, Animated, Platform } from "react-native";
import { useTVEventHandler } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { SettingsSection } from "./SettingsSection";
import { useSettingsStore } from "@/stores/settingsStore";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { useButtonAnimation } from "@/hooks/useAnimation";
import { Colors } from "@/constants/Colors";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import {isNativeTV} from "@/components/tv/TVFocusGate";
import {tvSettingsLayout as tv} from "@/utils/tvSettingsLayout";

interface APIConfigSectionProps {
  onChanged: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onPress?: () => void;
  hideDescription?: boolean;
}

export interface APIConfigSectionRef {
  setInputValue: (value: string) => void;
}

export const APIConfigSection = forwardRef<APIConfigSectionRef, APIConfigSectionProps>(
  ({ onChanged, onFocus, onBlur, onPress, hideDescription = false }, ref) => {
    const { draftApiBaseUrl: apiBaseUrl, setApiBaseUrl, remoteInputEnabled } = useSettingsStore();
    const { serverUrl } = useRemoteControlStore();
    const [isInputFocused, setIsInputFocused] = useState(false);
    const [isSectionFocused, setIsSectionFocused] = useState(false);
    const inputRef = useRef<TextInput>(null);
    const inputAnimationStyle = useButtonAnimation(isSectionFocused, 1.01);
    const deviceType = useResponsiveLayout().deviceType;

    const handleUrlChange = (url: string) => {
      setApiBaseUrl(url);
      onChanged();
    };

    useImperativeHandle(ref, () => ({
      setInputValue: (value: string) => {
        setApiBaseUrl(value);
        onChanged();
      },
    }));

    const handleSectionFocus = () => {
      setIsSectionFocused(true);
      onFocus?.();
    };

    const handleSectionBlur = () => {
      setIsSectionFocused(false);
      onBlur?.();
    };

    // TV遥控器事件处理
    const handleTVEvent = React.useCallback(
      (event: any) => {
        if (!isNativeTV && isSectionFocused && event.eventType === "select") {
          inputRef.current?.focus();
        }
      },
      [isSectionFocused]
    );

    const handlePress = () => {
      inputRef.current?.focus();
      onPress?.();
    }

    useTVEventHandler(handleTVEvent);

    const [selection, setSelection] = useState<{ start: number; end: number }>({
      start: 0,
      end: 0,
    });
    // 当用户手动移动光标或选中文本时，同步到 state（可选）
    const onSelectionChange = ({
      nativeEvent: { selection },
    }: any) => {
      setSelection(selection);
    };

    return (
      <SettingsSection focusable={!isNativeTV} onFocus={handleSectionFocus} onBlur={handleSectionBlur}
        {...Platform.isTV || deviceType !== 'tv' ? undefined : { onPress: handlePress }}
      >
        <View style={styles.inputContainer}>
          <View style={styles.titleContainer}>
            <ThemedText style={styles.sectionTitle}>API 地址</ThemedText>
            {!hideDescription && remoteInputEnabled && serverUrl && (
              <ThemedText style={styles.subtitle}>用手机访问 {serverUrl}，可远程输入</ThemedText>
            )}
          </View>
          <Animated.View style={inputAnimationStyle}>
            <TextInput
              ref={inputRef}
              style={[styles.input, isInputFocused && styles.inputFocused]}
              value={apiBaseUrl}
              onChangeText={handleUrlChange}
              placeholder="输入服务器地址"
              placeholderTextColor="#888"
              autoCapitalize="none"
              autoCorrect={false}
              onFocus={() => {
                setIsInputFocused(true);
                if(isNativeTV)handleSectionFocus();
                // 将光标移动到文本末尾
                const end = apiBaseUrl.length;
                setSelection({ start: end, end: end });
                // 有时需要延迟一下，让系统先完成 focus 再设置 selection
                //（在 Android 上更可靠）
                setTimeout(() => {
                  // 对于受控的 selection 已经生效，这里仅作保险
                  inputRef.current?.setNativeProps({ selection: { start: end, end: end } });
                }, 0);
              }}
              selection={selection}
              onSelectionChange={onSelectionChange} // 可选

              onBlur={() => {setIsInputFocused(false);if(isNativeTV)handleSectionBlur();}}
            />
          </Animated.View>
        </View>
      </SettingsSection>
    );
  }
);

APIConfigSection.displayName = "APIConfigSection";

const styles = StyleSheet.create({
  titleContainer: {
    flexDirection: isNativeTV?"column":"row",
    alignItems: isNativeTV?"flex-start":"center",
    marginBottom: isNativeTV?16:8,
  },
  sectionTitle: {
    fontSize: isNativeTV?tv.title:16,
    ...(isNativeTV?{lineHeight:38}:{}),
    fontWeight: "bold",
    marginRight: 12,
  },
  subtitle: {
    fontSize: isNativeTV?tv.description:12,
    ...(isNativeTV?{lineHeight:30}:{}),
    color: "#aaa",
    fontStyle: "italic",
  },
  inputContainer: {
    marginBottom: 12,
  },
  label: {
    fontSize: 16,
    marginBottom: 8,
    color: "#ccc",
  },
  input: {
    height: isNativeTV?tv.fieldHeight:50,
    borderWidth: 2,
    borderRadius: isNativeTV?16:8,
    paddingHorizontal: isNativeTV?24:15,
    fontSize: isNativeTV?tv.input:16,
    backgroundColor: isNativeTV?"rgba(255, 255, 255, 0.08)":"#3a3a3c",
    color: "white",
    borderColor: isNativeTV?"rgba(255, 255, 255, 0.12)":"transparent",
  },
  inputFocused: {
    borderColor: isNativeTV ? "#FFFFFF" : Colors.dark.primary,
    backgroundColor: isNativeTV ? "rgba(255, 255, 255, 0.14)" : "#3a3a3c",
    shadowColor: isNativeTV ? "#000000" : Colors.dark.primary,
    shadowOffset: { width: 0, height: isNativeTV ? 8 : 0 },
    shadowOpacity: isNativeTV ? 0.45 : 0.8,
    shadowRadius: isNativeTV ? 16 : 10,
    elevation: 5,
  },
});

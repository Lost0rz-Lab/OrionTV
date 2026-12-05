import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { View, FlatList, StyleSheet, ActivityIndicator, BackHandler, Pressable, TVEventControl, useTVEventHandler, HWEvent, Text } from "react-native";
import { useRouter } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import LivePlayer from "@/components/LivePlayer";
import { fetchAndParseM3u, getPlayableUrl, Channel } from "@/services/m3u";
import { ThemedView } from "@/components/ThemedView";
import { StyledButton } from "@/components/StyledButton";
import { TVPlayerModal } from "@/components/tv/TVPlayerModal";
import { TVFocusGate, isNativeTV } from "@/components/tv/TVFocusGate";
import { useSettingsStore } from "@/stores/settingsStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";
import { DeviceUtils } from "@/utils/DeviceUtils";

export default function LiveScreen() {
  const router = useRouter();
  const routeFocused = useIsFocused();
  const { m3uUrl } = useSettingsStore();

  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType, spacing } = responsiveConfig;

  const [channels, setChannels] = useState<Channel[]>([]);
  const [groupedChannels, setGroupedChannels] = useState<Record<string, Channel[]>>({});
  const [channelGroups, setChannelGroups] = useState<string[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string>("");

  const [currentChannelIndex, setCurrentChannelIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isChannelListVisible, setIsChannelListVisible] = useState(false);
  const [channelTitle, setChannelTitle] = useState<string | null>(null);
  const titleTimer = useRef<NodeJS.Timeout | null>(null);

  const selectedChannelUrl = channels.length > 0 && channels[currentChannelIndex] ? getPlayableUrl(channels[currentChannelIndex].url) : null;

  const showChannelTitle = useCallback((title: string) => {
    setChannelTitle(title);
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => setChannelTitle(null), 3500);
  }, []);

  useEffect(
    () => () => {
      if (titleTimer.current) clearTimeout(titleTimer.current);
    },
    []
  );

  useEffect(() => {
    let active = true;
    const loadChannels = async () => {
      if (!m3uUrl) {
        setChannels([]);
        setGroupedChannels({});
        setChannelGroups([]);
        return;
      }
      setIsLoading(true);
      try {
        const parsedChannels = await fetchAndParseM3u(m3uUrl);
        if (!active) return;
        setChannels(parsedChannels);

        const groups: Record<string, Channel[]> = parsedChannels.reduce(
          (acc, channel) => {
            const groupName = channel.group || "其他频道";
            if (!acc[groupName]) acc[groupName] = [];
            acc[groupName].push(channel);
            return acc;
          },
          {} as Record<string, Channel[]>
        );

        const groupNames = Object.keys(groups);
        setGroupedChannels(groups);
        setChannelGroups(groupNames);
        setSelectedGroup(groupNames[0] || "");

        if (parsedChannels.length > 0) {
          showChannelTitle(parsedChannels[0].name);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void loadChannels();
    return () => {
      active = false;
    };
  }, [m3uUrl, showChannelTitle]);

  useEffect(() => {
    if (!routeFocused) return;
    if (isNativeTV) TVEventControl.enableTVMenuKey();
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (isChannelListVisible) {
        setIsChannelListVisible(false);
        return true;
      }
      router.back();
      return true;
    });
    return () => {
      sub.remove();
      if (isNativeTV) TVEventControl.disableTVMenuKey();
    };
  }, [routeFocused, isChannelListVisible, router]);

  const handleSelectChannel = (channel: Channel) => {
    const globalIndex = channels.findIndex((c) => c.id === channel.id);
    if (globalIndex !== -1) {
      setCurrentChannelIndex(globalIndex);
      showChannelTitle(channel.name);
      setIsChannelListVisible(false);
    }
  };

  const changeChannel = useCallback(
    (direction: "next" | "prev") => {
      if (channels.length === 0) return;
      const newIndex =
        direction === "next"
          ? (currentChannelIndex + 1) % channels.length
          : (currentChannelIndex - 1 + channels.length) % channels.length;
      setCurrentChannelIndex(newIndex);
      showChannelTitle(channels[newIndex].name);
    },
    [channels, currentChannelIndex, showChannelTitle]
  );

  const handleTVEvent = useCallback(
    (event: HWEvent) => {
      if (deviceType !== "tv" || !routeFocused || isChannelListVisible) return;
      if (isNativeTV && event.eventKeyAction !== undefined && event.eventKeyAction !== 1) return;
      if (event.eventType === "down" || event.eventType === "up") setIsChannelListVisible(true);
      else if (event.eventType === "left") changeChannel("prev");
      else if (event.eventType === "right") changeChannel("next");
    },
    [changeChannel, isChannelListVisible, deviceType, routeFocused]
  );

  useTVEventHandler(deviceType === "tv" ? handleTVEvent : () => {});

  const dynamicStyles = useMemo(() => createResponsiveStyles(deviceType, spacing), [deviceType, spacing]);

  const renderLiveContent = () => (
    <>
      <TVFocusGate blocked={isChannelListVisible} style={{ flex: 1 }}>
        <LivePlayer
          streamUrl={selectedChannelUrl}
          channelTitle={channelTitle}
          onPlaybackStatusUpdate={() => {}}
          onOpenChannelList={channels.length > 0 ? () => setIsChannelListVisible(true) : () => router.push("/settings")}
          onBack={() => router.back()}
        />
        {isNativeTV && !isChannelListVisible && selectedChannelUrl && (
          <Pressable
            style={StyleSheet.absoluteFillObject}
            focusable
            hasTVPreferredFocus
            onPress={() => setIsChannelListVisible(true)}
            accessibilityLabel="打开电视直播频道列表"
          />
        )}
      </TVFocusGate>

      {isChannelListVisible && (
        <TVPlayerModal onClose={() => setIsChannelListVisible(false)}>
          <View style={dynamicStyles.modalContainer}>
            <View style={dynamicStyles.drawer}>
              <View style={dynamicStyles.drawerHeader}>
                <View>
                  <Text style={dynamicStyles.modalTitle}>直播频道选台</Text>
                  <Text style={dynamicStyles.modalSubtitle}>
                    共 {channels.length} 个频道 · 左右键快捷换台
                  </Text>
                </View>
                <View style={dynamicStyles.headerBtns}>
                  <StyledButton text="‹ 退出直播" variant="ghost" onPress={() => router.back()} style={dynamicStyles.headerBtn} />
                  <StyledButton text="收起" onPress={() => setIsChannelListVisible(false)} style={dynamicStyles.headerBtn} />
                </View>
              </View>

              <View style={dynamicStyles.listContainer}>
                <View style={dynamicStyles.groupColumn}>
                  <FlatList
                    data={channelGroups}
                    showsVerticalScrollIndicator={false}
                    keyExtractor={(item, index) => `group-${item}-${index}`}
                    renderItem={({ item }) => (
                      <StyledButton
                        text={item}
                        onPress={() => setSelectedGroup(item)}
                        isSelected={selectedGroup === item}
                        style={dynamicStyles.groupButton}
                        textStyle={dynamicStyles.groupButtonText}
                      />
                    )}
                  />
                </View>
                <View style={dynamicStyles.channelColumn}>
                  {isLoading ? (
                    <View style={dynamicStyles.centerSpin}>
                      <ActivityIndicator size="large" color="#FFFFFF" />
                    </View>
                  ) : (
                    <FlatList
                      data={groupedChannels[selectedGroup] || []}
                      showsVerticalScrollIndicator={false}
                      keyExtractor={(item, index) => `${item.id}-${item.group}-${index}`}
                      renderItem={({ item }) => {
                        const isActive = channels[currentChannelIndex]?.id === item.id;
                        return (
                          <StyledButton
                            text={`${isActive ? "▶ " : ""}${item.name || "未命名频道"}`}
                            onPress={() => handleSelectChannel(item)}
                            isSelected={isActive}
                            hasTVPreferredFocus={isActive}
                            style={dynamicStyles.channelItem}
                            textStyle={dynamicStyles.channelItemText}
                          />
                        );
                      }}
                    />
                  )}
                </View>
              </View>
            </View>
          </View>
        </TVPlayerModal>
      )}
    </>
  );

  const content = <ThemedView style={[commonStyles.container, dynamicStyles.container]}>{renderLiveContent()}</ThemedView>;

  if (deviceType === "tv") {
    return content;
  }

  return (
    <ResponsiveNavigation>
      <ResponsiveHeader title="直播" showBackButton />
      {content}
    </ResponsiveNavigation>
  );
}

const createResponsiveStyles = (deviceType: string, spacing: number) => {
  const isMobile = deviceType === "mobile";
  const isTablet = deviceType === "tablet";
  const isTV = deviceType === "tv" || isNativeTV;
  const minTouchTarget = DeviceUtils.getMinTouchTargetSize();

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: "#06080E",
    },
    modalContainer: {
      flex: 1,
      flexDirection: "row",
      justifyContent: isMobile ? "center" : "flex-end",
      backgroundColor: "rgba(4, 6, 12, 0.42)",
      paddingVertical: isTV ? 28 : 0,
      paddingRight: isTV ? 28 : 0,
    },
    drawer: {
      width: isMobile ? "94%" : isTablet ? 520 : 880,
      height: "100%",
      backgroundColor: "rgba(18, 22, 32, 0.95)",
      borderRadius: isTV ? 26 : isMobile ? 16 : 0,
      borderWidth: isTV ? 1 : 0,
      borderColor: "rgba(255, 255, 255, 0.14)",
      padding: isTV ? 32 : spacing,
      gap: isTV ? 18 : 12,
    },
    drawerHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    modalTitle: {
      color: "#FFFFFF",
      fontSize: isTV ? 30 : 18,
      lineHeight: isTV ? 38 : 24,
      fontWeight: "800",
    },
    modalSubtitle: {
      color: "#94A3B8",
      fontSize: isTV ? 18 : 13,
      lineHeight: isTV ? 24 : 18,
      marginTop: 4,
    },
    headerBtns: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    headerBtn: {
      minHeight: isTV ? 48 : 38,
      paddingHorizontal: 18,
    },
    listContainer: {
      flex: 1,
      flexDirection: isMobile ? "column" : "row",
      gap: isTV ? 18 : 10,
    },
    groupColumn: {
      flex: isMobile ? 0 : 1,
      maxWidth: isTV ? 270 : undefined,
      maxHeight: isMobile ? 130 : undefined,
    },
    channelColumn: {
      flex: isMobile ? 1 : 2,
    },
    centerSpin: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
    },
    groupButton: {
      marginVertical: isTV ? 5 : 3,
      minHeight: isTV ? 54 : isMobile ? minTouchTarget * 0.75 : 42,
      borderRadius: isTV ? 16 : 8,
    },
    groupButtonText: {
      fontSize: isTV ? 20 : 14,
      lineHeight: isTV ? 26 : 20,
    },
    channelItem: {
      marginVertical: isTV ? 5 : 3,
      minHeight: isTV ? 56 : isMobile ? minTouchTarget * 0.8 : 44,
      borderRadius: isTV ? 16 : 8,
      justifyContent: "flex-start",
    },
    channelItemText: {
      fontSize: isTV ? 21 : 14,
      lineHeight: isTV ? 27 : 20,
    },
  });
};

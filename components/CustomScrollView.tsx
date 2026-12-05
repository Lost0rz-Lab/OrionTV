import React, { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { View, StyleSheet, ScrollView, FlatList, ActivityIndicator, TouchableOpacity, BackHandler } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";

import { TVFocusScope, TVFocusRow, TVFocusCell } from "@/components/tv/TVFocusScope";

interface CustomScrollViewProps {
  data: any[];
  renderItem: ({ item, index }: { item: any; index: number }) => React.ReactNode;
  keyExtractor?: (item: any, index: number) => string;
  numColumns?: number;
  loading?: boolean;
  loadingMore?: boolean;
  error?: string | null;
  onEndReached?: () => void;
  loadMoreThreshold?: number;
  emptyMessage?: string;
  ListFooterComponent?: React.ComponentType<any> | React.ReactElement | null;
}

function groupItemsByRow(items: any[], columns: number) {
  const safeCols = Math.max(1, columns);
  const rows = [];
  for (let i = 0; i < items.length; i += safeCols) {
    rows.push(items.slice(i, i + safeCols));
  }
  return rows;
}

const CustomScrollView: React.FC<CustomScrollViewProps> = ({
  data,
  renderItem,
  keyExtractor,
  numColumns,
  loading = false,
  loadingMore = false,
  error = null,
  onEndReached,
  loadMoreThreshold = 200,
  emptyMessage = "暂无内容",
  ListFooterComponent,
}) => {
  const scrollViewRef = useRef<ScrollView>(null);
  const tvListRef = useRef<FlatList<any[]>>(null);
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType, cardWidth, spacing, columns } = responsiveConfig;

  const effectiveColumns = numColumns || columns;

  const scrollToTop = useCallback(() => {
    if (deviceType === "tv") tvListRef.current?.scrollToOffset({ offset: 0, animated: true });
    else scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  }, [deviceType]);

  useEffect(() => {
    if (deviceType === "tv" && showScrollToTop) {
      const backHandler = BackHandler.addEventListener("hardwareBackPress", () => {
        if (showScrollToTop) {
          scrollToTop();
          return true;
        }
        return false;
      });
      return () => backHandler.remove();
    }
  }, [showScrollToTop, deviceType, scrollToTop]);

  const handleScroll = useCallback(
    ({ nativeEvent }: { nativeEvent: any }) => {
      const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
      if (deviceType !== "tv") {
        const shouldShow = contentOffset.y > 200;
        setShowScrollToTop((prev) => (prev === shouldShow ? prev : shouldShow));
      }
      if (onEndReached && !loadingMore) {
        const isCloseToBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - loadMoreThreshold;
        if (isCloseToBottom) onEndReached();
      }
    },
    [deviceType, onEndReached, loadingMore, loadMoreThreshold]
  );

  const dynamicStyles = useMemo(
    () =>
      StyleSheet.create({
        listContent: {
          paddingBottom: spacing * 3,
          paddingHorizontal: deviceType === "tv" ? 44 : spacing / 2,
        },
        rowContainer: {
          flexDirection: "row",
          marginBottom: deviceType === "tv" ? 20 : spacing,
        },
        fullRowContainer: {
          justifyContent: deviceType === "tv" ? "flex-start" : "space-around",
          marginRight: spacing / 2,
        },
        partialRowContainer: {
          justifyContent: "flex-start",
        },
        itemContainer: {
          width: deviceType === "tv" ? cardWidth + 28 : cardWidth,
        },
        itemWithMargin: {
          width: deviceType === "tv" ? cardWidth + 28 : cardWidth,
          marginRight: deviceType === "tv" ? 0 : spacing,
        },
        scrollToTopButton: {
          position: "absolute",
          right: spacing,
          bottom: spacing * 2,
          backgroundColor: "rgba(0, 0, 0, 0.6)",
          padding: spacing,
          borderRadius: spacing,
        },
      }),
    [deviceType, cardWidth, spacing]
  );

  const rows = useMemo(() => groupItemsByRow(data, effectiveColumns), [data, effectiveColumns]);
  const focusRows = useMemo(() => rows.map((row, index) => ({ key: String(index), count: row.length })), [rows]);

  const renderFooter = () => {
    if (ListFooterComponent) {
      if (React.isValidElement(ListFooterComponent)) return ListFooterComponent;
      if (typeof ListFooterComponent === "function") {
        const Component = ListFooterComponent as React.ComponentType<any>;
        return <Component />;
      }
      return null;
    }
    if (loadingMore) {
      return <ActivityIndicator style={{ marginVertical: 20 }} size="large" />;
    }
    return null;
  };

  if (loading) {
    return (
      <View style={commonStyles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (error) {
    return (
      <View style={commonStyles.center}>
        <ThemedText type="subtitle" style={{ padding: spacing }}>
          {error}
        </ThemedText>
      </View>
    );
  }

  if (data.length === 0) {
    return (
      <View style={commonStyles.center}>
        <ThemedText>{emptyMessage}</ThemedText>
      </View>
    );
  }

  const renderRow = (row: any[], rowIndex: number) => {
    const isFullRow = row.length === effectiveColumns;
    const rowStyle = isFullRow ? dynamicStyles.fullRowContainer : dynamicStyles.partialRowContainer;

    return (
      <TVFocusRow key={rowIndex} style={[dynamicStyles.rowContainer, rowStyle, { width: "100%" }]}>
        {row.map((item, itemIndex) => {
          const actualIndex = rowIndex * effectiveColumns + itemIndex;
          const isLastItemInPartialRow = !isFullRow && itemIndex === row.length - 1;
          const itemStyle = isLastItemInPartialRow ? dynamicStyles.itemContainer : dynamicStyles.itemWithMargin;

          return (
            <View
              key={keyExtractor ? keyExtractor(item, actualIndex) : actualIndex}
              style={isFullRow ? dynamicStyles.itemContainer : itemStyle}
            >
              <TVFocusCell row={String(rowIndex)} index={itemIndex}>
                {renderItem({ item, index: actualIndex })}
              </TVFocusCell>
            </View>
          );
        })}
      </TVFocusRow>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <TVFocusScope rows={focusRows}>
        {deviceType === "tv" ? (
          <FlatList
            ref={tvListRef}
            data={rows}
            keyExtractor={(_, index) => String(index)}
            renderItem={({ item, index }) => renderRow(item, index)}
            initialNumToRender={5}
            maxToRenderPerBatch={5}
            windowSize={9}
            removeClippedSubviews={false}
            contentContainerStyle={dynamicStyles.listContent}
            onScroll={onEndReached ? handleScroll : undefined}
            scrollEventThrottle={onEndReached ? 64 : undefined}
            showsVerticalScrollIndicator={false}
            ListFooterComponent={renderFooter()}
          />
        ) : (
          <ScrollView
            removeClippedSubviews={true}
            ref={scrollViewRef}
            contentContainerStyle={dynamicStyles.listContent}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={true}
          >
            {rows.map(renderRow)}
            {renderFooter()}
          </ScrollView>
        )}
      </TVFocusScope>
      {deviceType !== "tv" && showScrollToTop && (
        <TouchableOpacity style={dynamicStyles.scrollToTopButton} onPress={scrollToTop} activeOpacity={0.8}>
          <ThemedText>⬆️</ThemedText>
        </TouchableOpacity>
      )}
    </View>
  );
};

export default CustomScrollView;

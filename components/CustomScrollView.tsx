import React, { useCallback, useRef, useState, useEffect } from "react";
import { View, StyleSheet, ScrollView, FlatList, ActivityIndicator, TouchableOpacity, BackHandler } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";

import { TVFocusScope, TVFocusRow, TVFocusCell } from "@/components/tv/TVFocusScope";

interface CustomScrollViewProps {
  data: any[];
  renderItem: ({ item, index }: { item: any; index: number }) => React.ReactNode;
  keyExtractor?: (item:any,index:number)=>string;
  numColumns?: number; // 如果不提供，将使用响应式默认值
  loading?: boolean;
  loadingMore?: boolean;
  error?: string | null;
  onEndReached?: () => void;
  loadMoreThreshold?: number;
  emptyMessage?: string;
  ListFooterComponent?: React.ComponentType<any> | React.ReactElement | null;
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
  const tvListRef=useRef<FlatList<any[]>>(null);
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType } = responsiveConfig;

  // 添加返回键处理逻辑
  useEffect(() => {
    if (deviceType === 'tv') {
      const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
        if (showScrollToTop) {
          scrollToTop();
          return true; // 阻止默认的返回行为
        }
        return false; // 允许默认的返回行为
      });

      return () => backHandler.remove();
    }
  }, [showScrollToTop,deviceType]);

  // 使用响应式列数，如果没有明确指定的话
  const effectiveColumns = numColumns || responsiveConfig.columns;

  const handleScroll = useCallback(
    ({ nativeEvent }: { nativeEvent: any }) => {
      const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
      const isCloseToBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - loadMoreThreshold;

      // 显示/隐藏返回顶部按钮
      setShowScrollToTop(contentOffset.y > 200);

      if (isCloseToBottom && !loadingMore && onEndReached) {
        onEndReached();
      }
    },
    [onEndReached, loadingMore, loadMoreThreshold]
  );

  const scrollToTop = () => {
    if(deviceType==="tv")tvListRef.current?.scrollToOffset({offset:0,animated:true});
    else scrollViewRef.current?.scrollTo({y:0,animated:true});
  };

  const renderFooter = () => {
    if (ListFooterComponent) {
      if (React.isValidElement(ListFooterComponent)) {
        return ListFooterComponent;
      } else if (typeof ListFooterComponent === "function") {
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
        <ThemedText type="subtitle" style={{ padding: responsiveConfig.spacing }}>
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

  // 将数据按行分组
  const groupItemsByRow = (items: any[], columns: number) => {
    const rows = [];
    for (let i = 0; i < items.length; i += columns) {
      rows.push(items.slice(i, i + columns));
    }
    return rows;
  };

  const rows = groupItemsByRow(data, effectiveColumns);
  const focusRows = rows.map((row,index)=>({key:String(index),count:row.length}));

  // 动态样式
  const dynamicStyles = StyleSheet.create({
    listContent: {
      paddingBottom: responsiveConfig.spacing * 3,
      paddingHorizontal: deviceType === "tv" ? 44 : responsiveConfig.spacing / 2,
    },
    rowContainer: {
      flexDirection: "row",
      marginBottom: deviceType === "tv" ? 20 : responsiveConfig.spacing,
    },
    fullRowContainer: {
      justifyContent: deviceType === "tv" ? "flex-start" : "space-around",
      marginRight: responsiveConfig.spacing / 2,
    },
    partialRowContainer: {
      justifyContent: "flex-start",
    },
    itemContainer: {
      width: deviceType === "tv" ? responsiveConfig.cardWidth + 28 : responsiveConfig.cardWidth,
    },
    itemWithMargin: {
      width: deviceType === "tv" ? responsiveConfig.cardWidth + 28 : responsiveConfig.cardWidth,
      marginRight: deviceType === "tv" ? 0 : responsiveConfig.spacing,
    },
    scrollToTopButton: {
      position: 'absolute',
      right: responsiveConfig.spacing,
      bottom: responsiveConfig.spacing * 2,
      backgroundColor: 'rgba(0, 0, 0, 0.6)',
      padding: responsiveConfig.spacing,
      borderRadius: responsiveConfig.spacing,
      opacity: showScrollToTop ? 1 : 0,
    },
  });

  const renderRow=(row:any[],rowIndex:number)=>{
              const isFullRow = row.length === effectiveColumns;
              const rowStyle = isFullRow ? dynamicStyles.fullRowContainer : dynamicStyles.partialRowContainer;

              return (
                <TVFocusRow key={rowIndex} style={[dynamicStyles.rowContainer, rowStyle, {width:"100%"}]}>
                  {row.map((item, itemIndex) => {
                    const actualIndex = rowIndex * effectiveColumns + itemIndex;
                    const isLastItemInPartialRow = !isFullRow && itemIndex === row.length - 1;
                    const itemStyle = isLastItemInPartialRow ? dynamicStyles.itemContainer : dynamicStyles.itemWithMargin;

                    const cardProps = {
                      key: keyExtractor?keyExtractor(item,actualIndex):actualIndex,
                      style: isFullRow ? dynamicStyles.itemContainer : itemStyle,
                    };

                    return (
                      <View {...cardProps}>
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
      {deviceType==="tv"?<FlatList ref={tvListRef} data={rows} keyExtractor={(_,index)=>String(index)} renderItem={({item,index})=>renderRow(item,index)}
        initialNumToRender={5} maxToRenderPerBatch={5} windowSize={9} removeClippedSubviews={false} contentContainerStyle={dynamicStyles.listContent}
        onScroll={handleScroll} scrollEventThrottle={32} showsVerticalScrollIndicator={false} ListFooterComponent={renderFooter()}/>:
      <ScrollView
        removeClippedSubviews={true}
        ref={scrollViewRef}
        contentContainerStyle={dynamicStyles.listContent}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={true}
      >
        {data.length > 0 ? (
          <>
            {rows.map(renderRow)}
            {renderFooter()}
          </>
        ) : (
          <View style={commonStyles.center}>
            <ThemedText>{emptyMessage}</ThemedText>
          </View>
        )}
      </ScrollView>}
      </TVFocusScope>
      {deviceType!=='tv' && (
        <TouchableOpacity
          style={dynamicStyles.scrollToTopButton}
          onPress={scrollToTop}
          activeOpacity={0.8}
        >
          <ThemedText>⬆️</ThemedText>
        </TouchableOpacity>
      )}
    </View>
  );
};

export default CustomScrollView;

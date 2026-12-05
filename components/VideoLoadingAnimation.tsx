import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, Animated, Easing, Platform } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

interface VideoLoadingAnimationProps {
  showProgressBar?: boolean;
  title?: string;
  subtitle?: string;
}

const isTV = Platform.isTV;

const VideoLoadingAnimation: React.FC<VideoLoadingAnimationProps> = ({
  showProgressBar = true,
  title,
  subtitle,
}) => {
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.quad),
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1100,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.quad),
        }),
      ])
    );

    const shimmerLoop = Animated.loop(
      Animated.timing(shimmerAnim, {
        toValue: 1,
        duration: 1500,
        useNativeDriver: true,
        easing: Easing.inOut(Easing.cubic),
      })
    );

    pulseLoop.start();
    shimmerLoop.start();

    return () => {
      pulseLoop.stop();
      shimmerLoop.stop();
    };
  }, [pulseAnim, shimmerAnim]);

  const iconScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1.05],
  });
  const iconOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.78, 1],
  });
  const trackWidth = isTV ? 360 : 240;
  const barWidth = isTV ? 140 : 96;
  const shimmerTranslateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-barWidth, trackWidth],
  });

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Animated.View style={[styles.emblemRing, { opacity: iconOpacity, transform: [{ scale: iconScale }] }]}>
          <View style={styles.playTriangle} />
        </Animated.View>

        {title ? (
          <Text numberOfLines={1} style={styles.titleText}>
            {title}
          </Text>
        ) : null}

        <Text numberOfLines={1} style={styles.subtitleText}>
          {subtitle || "正在准备高清画面…"}
        </Text>

        {showProgressBar && (
          <View style={[styles.progressTrack, { width: trackWidth }]}>
            <Animated.View
              style={[
                styles.shimmerSlider,
                {
                  width: barWidth,
                  transform: [{ translateX: shimmerTranslateX }],
                },
              ]}
            >
              <LinearGradient
                colors={["rgba(96, 165, 250, 0)", "#60A5FA", "#F8FAFC", "rgba(96, 165, 250, 0)"]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: "100%",
    backgroundColor: "rgba(8, 10, 16, 0.86)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  card: {
    alignItems: "center",
    justifyContent: "center",
    maxWidth: isTV ? 720 : 340,
    gap: isTV ? 14 : 10,
  },
  emblemRing: {
    width: isTV ? 84 : 64,
    height: isTV ? 84 : 64,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: isTV ? 6 : 4,
  },
  playTriangle: {
    width: 0,
    height: 0,
    marginLeft: isTV ? 5 : 4,
    borderStyle: "solid",
    borderLeftWidth: isTV ? 22 : 16,
    borderLeftColor: "#F8FAFC",
    borderTopWidth: isTV ? 13 : 10,
    borderTopColor: "transparent",
    borderBottomWidth: isTV ? 13 : 10,
    borderBottomColor: "transparent",
  },
  titleText: {
    color: "#FFFFFF",
    fontSize: isTV ? 28 : 18,
    lineHeight: isTV ? 36 : 24,
    fontWeight: "800",
    textAlign: "center",
  },
  subtitleText: {
    color: "#94A3B8",
    fontSize: isTV ? 20 : 14,
    lineHeight: isTV ? 26 : 20,
    fontWeight: "600",
    textAlign: "center",
  },
  progressTrack: {
    height: isTV ? 6 : 4,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 999,
    marginTop: isTV ? 10 : 6,
    overflow: "hidden",
  },
  shimmerSlider: {
    height: "100%",
    borderRadius: 999,
  },
});

export default VideoLoadingAnimation;

import React, { memo, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  View,
  NativeModules,
  Platform,
  findNodeHandle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { ArtworkPalette, neutralPalette, paletteFromPixels } from "@/utils/tvArtworkPalette";
import TVCinematicButton from "./TVCinematicButton";
import { TVFocusRow, TVFocusCell } from "./TVFocusScope";

type Art = {
  backdrop?: string;
  poster?: ImageSourcePropType;
  onPosterError?: () => void;
  onBackdropLoad?: () => void;
  onBackdropError?: () => void;
  palette?: ArtworkPalette;
  onPalette?: (palette: ArtworkPalette) => void;
};

function PaletteImage({
  source,
  cover,
  onError,
  onReady,
  onPalette,
}: {
  source: ImageSourcePropType;
  cover: boolean;
  onError?: () => void;
  onReady?: () => void;
  onPalette?: Art["onPalette"];
}) {
  const ref = useRef<React.ElementRef<typeof Image>>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    alive = useRef(true);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    alive.current = true;
    fadeAnim.setValue(0);
    return () => {
      alive.current = false;
      fadeAnim.stopAnimation();
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [fadeAnim]);

  const sampled = useRef(false);
  const loaded = () => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
    onReady?.();
    if (sampled.current || !onPalette || !Platform.isTV || !NativeModules.OrionArtworkPalette?.sampleImage) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const tag = findNodeHandle(ref.current);
      if (!tag || !alive.current) return;
      sampled.current = true;
      void Promise.resolve(NativeModules.OrionArtworkPalette.sampleImage(tag))
        .then((pixels) => {
          if (alive.current) onPalette(paletteFromPixels(pixels));
        })
        .catch(() => {});
    }, 140);
  };

  return (
    <Animated.View style={[cover ? styles.fill : styles.poster, { opacity: fadeAnim }]}>
      <Image
        ref={ref}
        source={source}
        resizeMode={cover ? "cover" : "contain"}
        style={styles.fill}
        onLoad={loaded}
        onError={() => {
          if (timer.current !== null) clearTimeout(timer.current);
          alive.current = false;
          onError?.();
        }}
      />
    </Animated.View>
  );
}

function useArt(backdrop?: string, poster?: ImageSourcePropType) {
  const [failed, setFailed] = useState("");
  const live = useRef(backdrop);
  live.current = backdrop;
  const art = backdrop && failed !== backdrop ? backdrop : undefined;
  return {
    art,
    source: art ? { uri: art } : poster,
    fail: () => {
      if (art && live.current === art) setFailed(art);
    },
  };
}

// Palette-derived ambient light across the page without a second full-screen 1080P Gaussian blur pass.
export function TVPageAmbient({ palette = neutralPalette }: Art) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: palette.base }]}>
      <LinearGradient
        colors={[palette.veil, palette.panel, palette.base]}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
    </View>
  );
}

// Native-driven breathing poster skeletons matching 216x324 VideoCard.tv geometry.
export const TVPosterSkeletonRow = memo(({ count = 7 }: { count?: number }) => {
  const pulse = useRef(new Animated.Value(0.38)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.76, duration: 950, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.38, duration: 950, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.skeletonRow}>
      {Array.from({ length: count }, (_, idx) => (
        <Animated.View key={idx} style={[styles.skeletonWrap, { opacity: pulse }]}>
          <View style={styles.skeletonPoster} />
          <View style={styles.skeletonTitleBar} />
          <View style={styles.skeletonSubBar} />
        </Animated.View>
      ))}
    </View>
  );
});
TVPosterSkeletonRow.displayName = "TVPosterSkeletonRow";

export const TVPosterSkeletonGrid = memo(({ columns = 7, rows = 2 }: { columns?: number; rows?: number }) => (
  <View style={styles.skeletonGrid}>
    {Array.from({ length: rows }, (_, r) => (
      <TVPosterSkeletonRow key={r} count={columns} />
    ))}
  </View>
));
TVPosterSkeletonGrid.displayName = "TVPosterSkeletonGrid";

export function TVEmptyStateCard({
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  focusRowKey,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  focusRowKey?: string;
}) {
  const buttons = (
    <View style={styles.emptyActions}>
      {actionLabel && onAction ? (
        focusRowKey ? (
          <TVFocusCell row={focusRowKey} index={0}>
            <TVCinematicButton primary preferred label={actionLabel} onPress={onAction} />
          </TVFocusCell>
        ) : (
          <TVCinematicButton primary preferred label={actionLabel} onPress={onAction} />
        )
      ) : null}
      {secondaryLabel && onSecondary ? (
        focusRowKey ? (
          <TVFocusCell row={focusRowKey} index={actionLabel && onAction ? 1 : 0}>
            <TVCinematicButton label={secondaryLabel} onPress={onSecondary} />
          </TVFocusCell>
        ) : (
          <TVCinematicButton label={secondaryLabel} onPress={onSecondary} />
        )
      ) : null}
    </View>
  );

  return (
    <View style={styles.emptyCenter}>
      <View style={styles.emptyCard}>
        <Text style={styles.emptyTitle}>{title}</Text>
        <Text style={styles.emptyDesc}>{description}</Text>
        {focusRowKey ? <TVFocusRow>{buttons}</TVFocusRow> : buttons}
      </View>
    </View>
  );
}

export default function TVCinematicBackground({
  backdrop,
  poster,
  onPosterError,
  onBackdropLoad,
  onBackdropError,
  palette = neutralPalette,
  onPalette,
}: Art) {
  const { art, source, fail } = useArt(backdrop, poster);
  const failBackdrop = () => {
    fail();
    onBackdropError?.();
  };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      {/* Skip occluded 1080P Gaussian blur when full-bleed landscape backdrop is active */}
      {source && !art && (
        <Image source={source} resizeMode="cover" blurRadius={36} style={[styles.fill, { opacity: 0.56 }]} onError={onPosterError} />
      )}
      {source && (
        <PaletteImage
          key={art || Image.resolveAssetSource(source)?.uri || "poster"}
          source={source}
          cover={!!art}
          onReady={art ? onBackdropLoad : undefined}
          onError={art ? failBackdrop : onPosterError}
          onPalette={onPalette}
        />
      )}
      <LinearGradient
        colors={["rgba(9,12,19,0.72)", "rgba(9,12,19,0.22)", "rgba(9,12,19,0)"]}
        locations={[0, 0.22, 0.45]}
        style={StyleSheet.absoluteFillObject}
      />
      <LinearGradient
        colors={[palette.veil, "rgba(9,12,19,0.56)", "rgba(9,12,19,0.08)", "rgba(9,12,19,0)"]}
        locations={[0, 0.36, 0.74, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFillObject}
      />
      <LinearGradient
        colors={["rgba(9,12,19,0)", "rgba(9,12,19,0)", "rgba(11,13,19,0.88)"]}
        locations={[0, 0.58, 1]}
        style={StyleSheet.absoluteFillObject}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject, width: "100%", height: "100%" },
  poster: { position: "absolute", right: "5%", top: 0, width: "48%", height: "100%" },
  skeletonRow: {
    flexDirection: "row",
    paddingHorizontal: 46,
    paddingVertical: 8,
    overflow: "hidden",
  },
  skeletonGrid: {
    gap: 16,
    paddingTop: 6,
  },
  skeletonWrap: {
    width: 228,
    marginHorizontal: 8,
    gap: 10,
  },
  skeletonPoster: {
    width: 216,
    height: 324,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.06)",
  },
  skeletonTitleBar: {
    width: 156,
    height: 18,
    borderRadius: 6,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  skeletonSubBar: {
    width: 96,
    height: 14,
    borderRadius: 5,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  emptyCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 48,
    paddingVertical: 56,
  },
  emptyCard: {
    width: "100%",
    maxWidth: 720,
    backgroundColor: "rgba(20, 24, 34, 0.88)",
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.13)",
    paddingHorizontal: 44,
    paddingVertical: 38,
    alignItems: "center",
    gap: 16,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 32,
    lineHeight: 40,
    fontWeight: "800",
    textAlign: "center",
  },
  emptyDesc: {
    color: "#94A3B8",
    fontSize: 20,
    lineHeight: 29,
    textAlign: "center",
    marginBottom: 6,
  },
  emptyActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 14,
  },
});

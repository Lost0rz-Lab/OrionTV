import { useRef, useEffect } from 'react';
import { Animated, Platform } from 'react-native';

export const useButtonAnimation = (isFocused: boolean, size: number = 1.1) => {
  const scaleValue = useRef(new Animated.Value(1)).current;
  const targetScale = Platform.isTV ? (size === 1.1 ? 1.04 : size) : size;

  useEffect(() => {
    if (Platform.isTV) {
      Animated.spring(scaleValue, {
        toValue: isFocused ? targetScale : 1,
        damping: 18,
        stiffness: 240,
        mass: 0.8,
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.spring(scaleValue, {
      toValue: isFocused ? targetScale : 1,
      friction: 5,
      useNativeDriver: true,
    }).start();
  }, [isFocused, scaleValue, targetScale]);

  return {
    transform: [{ scale: scaleValue }],
  };
};

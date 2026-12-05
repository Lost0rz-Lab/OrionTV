import {Platform, useWindowDimensions} from 'react-native';

export function useScale(): number {
  const {width} = useWindowDimensions();
  if (!Platform.isTV) {
    return 1;
  }
  return Math.min(1.35, Math.max(1.15, width / 1500));
}

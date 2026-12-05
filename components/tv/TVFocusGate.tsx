import React from "react";
import {Platform,TVFocusGuideView,View,ViewProps} from "react-native";

export const isNativeTV = Platform.OS === "ios" && Platform.isTV;

// On tvOS 0.74, a focus guide with autoFocus and focusable=false disables
// native interaction for the whole guide subtree. Keep screen state mounted.
export function TVFocusGate({blocked=false,children,...props}:ViewProps&{blocked?:boolean}) {
  if(!isNativeTV)return <View {...props}>{children}</View>;
  return <TVFocusGuideView autoFocus focusable={!blocked} {...props}
    pointerEvents={blocked?"none":"auto"}
    accessibilityElementsHidden={blocked}
    importantForAccessibility={blocked?"no-hide-descendants":"auto"}>
    {children}
  </TVFocusGuideView>;
}

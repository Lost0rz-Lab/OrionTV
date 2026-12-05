import React from "react";
import {Modal,StyleSheet,TVFocusGuideView} from "react-native";
import {isNativeTV} from "./TVFocusGate";

export function TVPlayerModal({children,onClose}:{children:React.ReactNode;onClose:()=>void}){
  if(!isNativeTV)return <Modal visible transparent animationType="slide" onRequestClose={onClose}>{children}</Modal>;
  // Same-scene modal, with the playback subtree gated by the play screen.
  return <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={styles.overlay}>{children}</TVFocusGuideView>;
}
const styles=StyleSheet.create({overlay:{...StyleSheet.absoluteFillObject,zIndex:40}});

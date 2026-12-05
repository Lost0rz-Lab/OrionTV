import React from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import {TVPlayerModal} from "./tv/TVPlayerModal";
import {isNativeTV} from "./tv/TVFocusGate";
import usePlayerStore from "@/stores/playerStore";

interface SpeedOption {
  rate: number;
  label: string;
}

const SPEED_OPTIONS: SpeedOption[] = [
  { rate: 0.5, label: "0.5x" },
  { rate: 0.75, label: "0.75x" },
  { rate: 1.0, label: "1x" },
  { rate: 1.25, label: "1.25x" },
  { rate: 1.5, label: "1.5x" },
  { rate: 1.75, label: "1.75x" },
  { rate: 2.0, label: "2x" },
];

export const SpeedSelectionModal: React.FC = () => {
  const showSpeedModal=usePlayerStore(s=>s.showSpeedModal),setShowSpeedModal=usePlayerStore(s=>s.setShowSpeedModal),playbackRate=usePlayerStore(s=>s.playbackRate),setPlaybackRate=usePlayerStore(s=>s.setPlaybackRate);

  const onSelectSpeed = (rate: number) => {
    setPlaybackRate(rate);
    setShowSpeedModal(false);
  };

  const onClose = () => {
    setShowSpeedModal(false);
  };

  const [initialFocus,setInitialFocus]=React.useState(true);
  React.useEffect(()=>{if(!showSpeedModal)setInitialFocus(true);},[showSpeedModal]);
  if(!showSpeedModal)return null;
  return (
    <TVPlayerModal onClose={onClose}>
      <View style={styles.modalContainer}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>播放速度</Text>
          <FlatList
            data={SPEED_OPTIONS}
            numColumns={3}
            contentContainerStyle={styles.speedList}
            keyExtractor={(item) => `speed-${item.rate}`}
            renderItem={({ item }) => (
              <StyledButton
                text={item.label}
                onPress={() => onSelectSpeed(item.rate)}
                isSelected={playbackRate === item.rate}
                hasTVPreferredFocus={(!isNativeTV||initialFocus)&&(playbackRate === item.rate)}
                  onFocus={()=>{if(isNativeTV)setInitialFocus(false);}}
                style={styles.speedItem}
                textStyle={styles.speedItemText}
              />
            )}
          />
          {isNativeTV&&<StyledButton text="返回" onPress={onClose} textStyle={{fontSize:26,lineHeight:34}}/>}
        </View>
      </View>
    </TVPlayerModal>
  );
};

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  modalContent: {
    width: isNativeTV?820:500,
    height: "100%",
    backgroundColor: "rgba(0, 0, 0, 0.85)",
    padding: isNativeTV?40:20,
  },
  modalTitle: {
    color: "white",
    marginBottom: 12,
    textAlign: "center",
    fontSize: isNativeTV?30:18,
    fontWeight: "bold",
  },
  speedList: {
    justifyContent: "flex-start",
  },
  speedItem: {
    paddingVertical: 10,
    margin: 4,
    marginLeft: 10,
    marginRight: 8,
    width: "30%",
  },
  speedItemText: {
    fontSize: isNativeTV?22:16,
  },
});
import React, { useState,useEffect } from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import {TVPlayerModal} from "./tv/TVPlayerModal";
import {isNativeTV} from "./tv/TVFocusGate";
import usePlayerStore from "@/stores/playerStore";

interface EpisodeSelectionModalProps {}

export const EpisodeSelectionModal: React.FC<EpisodeSelectionModalProps> = () => {
  const showEpisodeModal=usePlayerStore(s=>s.showEpisodeModal),episodes=usePlayerStore(s=>s.episodes),currentEpisodeIndex=usePlayerStore(s=>s.currentEpisodeIndex),playEpisode=usePlayerStore(s=>s.playEpisode),setShowEpisodeModal=usePlayerStore(s=>s.setShowEpisodeModal);

  const [episodeGroupSize] = useState(30);
  const [selectedEpisodeGroup, setSelectedEpisodeGroup] = useState(0);
  useEffect(()=>{if(showEpisodeModal)setSelectedEpisodeGroup(Math.max(0,Math.floor(currentEpisodeIndex/episodeGroupSize)));},[showEpisodeModal,currentEpisodeIndex,episodeGroupSize]);

  const onSelectEpisode = (index: number) => {
    playEpisode(index);
    setShowEpisodeModal(false);
  };

  const onClose = () => {
    setShowEpisodeModal(false);
  };

  const [initialFocus,setInitialFocus]=React.useState(true);
  React.useEffect(()=>{if(!showEpisodeModal)setInitialFocus(true);},[showEpisodeModal]);
  if(!showEpisodeModal)return null;
  return (
    <TVPlayerModal onClose={onClose}>
      <View style={styles.modalContainer}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>选择剧集</Text>

          {episodes.length > episodeGroupSize && (
            <View style={styles.episodeGroupContainer}>
              {Array.from({ length: Math.ceil(episodes.length / episodeGroupSize) }, (_, groupIndex) => (
                <StyledButton
                  key={groupIndex}
                  text={`${groupIndex * episodeGroupSize + 1}-${Math.min(
                    (groupIndex + 1) * episodeGroupSize,
                    episodes.length
                  )}`}
                  onPress={() => setSelectedEpisodeGroup(groupIndex)}
                  isSelected={selectedEpisodeGroup === groupIndex}
                  style={styles.episodeGroupButton}
                  textStyle={styles.episodeGroupButtonText}
                />
              ))}
            </View>
          )}
          <FlatList
            data={episodes.slice(
              selectedEpisodeGroup * episodeGroupSize,
              (selectedEpisodeGroup + 1) * episodeGroupSize
            )}
            numColumns={5}
            contentContainerStyle={styles.episodeList}
            keyExtractor={(_, index) => `episode-${selectedEpisodeGroup * episodeGroupSize + index}`}
            renderItem={({ item, index }) => {
              const absoluteIndex = selectedEpisodeGroup * episodeGroupSize + index;
              return (
                <StyledButton
                  text={item.title || `第 ${absoluteIndex + 1} 集`}
                  onPress={() => onSelectEpisode(absoluteIndex)}
                  isSelected={currentEpisodeIndex === absoluteIndex}
                  hasTVPreferredFocus={(!isNativeTV||initialFocus)&&(currentEpisodeIndex === absoluteIndex)}
                  onFocus={()=>{if(isNativeTV)setInitialFocus(false);}}
                  style={styles.episodeItem}
                  textStyle={styles.episodeItemText}
                />
              );
            }}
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
    width: isNativeTV?820:600,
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
  episodeList: {
    justifyContent: "flex-start",
  },
  episodeItem: {
    paddingVertical: 2,
    margin: 4,
    width: "18%",
  },
  episodeItemText: {
    fontSize: isNativeTV?22:14,
  },
  episodeGroupContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  episodeGroupButton: {
    paddingHorizontal: 6,
    margin: 8,
  },
  episodeGroupButtonText: {
    fontSize: isNativeTV?22:12,
  },
});

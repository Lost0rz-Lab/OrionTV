import React from "react";
import { View, Text, StyleSheet, FlatList } from "react-native";
import { StyledButton } from "./StyledButton";
import {TVPlayerModal} from "./tv/TVPlayerModal";
import {isNativeTV} from "./tv/TVFocusGate";
import useDetailStore from "@/stores/detailStore";
import usePlayerStore from "@/stores/playerStore";
import {api} from "@/services/api";
import {useDirectSamples} from "@/hooks/useDirectSamples";
import {directEpisode,directBenchmarkAvailable,sampleLabel,sourceSampleKey} from "@/services/directBenchmark";
import Logger from '@/utils/Logger';

const logger = Logger.withTag('SourceSelectionModal');

export const SourceSelectionModal: React.FC = () => {
  const showSourceModal=usePlayerStore(s=>s.showSourceModal),setShowSourceModal=usePlayerStore(s=>s.setShowSourceModal),loadVideo=usePlayerStore(s=>s.loadVideo),currentEpisodeIndex=usePlayerStore(s=>s.currentEpisodeIndex);
  const legacyResults=useDetailStore(s=>api.isLibreTV?undefined:s.searchResults),legacyDetail=useDetailStore(s=>api.isLibreTV?null:s.detail);
  const playbackDetail=usePlayerStore(s=>s.playbackDetail),playbackSources=usePlayerStore(s=>s.playbackSources);
  const searchResults=api.isLibreTV?playbackSources:legacyResults||[],detail=api.isLibreTV?playbackDetail:legacyDetail;
  const samples=useDirectSamples(searchResults,Math.max(0,currentEpisodeIndex),showSourceModal);

  const onSelectSource = (index: number) => {
    if(!searchResults[index])return;
    logger.debug("onSelectSource", index, searchResults[index].source, detail?.source);
    if (searchResults[index].source !== detail?.source||String(searchResults[index].id)!==String(detail?.id)) {
      const newDetail = searchResults[index];
      if(!newDetail.episodes[currentEpisodeIndex])return;
      if(!api.isLibreTV)void useDetailStore.getState().setDetail(newDetail);
      
      // Reload the video with the new source, preserving current position
      const status=usePlayerStore.getState().status;
      const currentPosition = api.isLibreTV?0:status?.isLoaded?status.positionMillis:undefined;
      loadVideo({
        source: newDetail.source,
        id: newDetail.id.toString(),
        episodeIndex: currentEpisodeIndex,
        title: newDetail.title,
        position: currentPosition,fromPlayback:api.isLibreTV
      });
    }
    setShowSourceModal(false);
  };

  const onClose = () => {
    setShowSourceModal(false);
  };

  const [initialFocus,setInitialFocus]=React.useState(true);
  React.useEffect(()=>{if(!showSourceModal)setInitialFocus(true);},[showSourceModal]);
  if(!showSourceModal)return null;
  return (
    <TVPlayerModal onClose={onClose}>
      <View style={styles.modalContainer}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>选择播放源</Text>
          {api.isLibreTV&&!!detail&&detail.episodes.length>1&&<Text style={styles.modalTitle}>切换后按集数播放，请核对剧集内容</Text>}
          <FlatList
            data={searchResults}
            numColumns={2}
            contentContainerStyle={styles.sourceList}
            keyExtractor={(item, index) => `source-${item.source}-${index}`}
            renderItem={({ item, index }) => (
              <StyledButton
                text={api.isLibreTV?item.source_name+"\n"+(!directEpisode(item,Math.max(0,currentEpisodeIndex))?"无 HTTPS 直连":!directBenchmarkAvailable()?"测速不可用":sampleLabel(samples[sourceSampleKey(item,Math.max(0,currentEpisodeIndex))])):item.source_name}
                onPress={() => onSelectSource(index)}
                isSelected={detail?.source === item.source&&String(detail?.id)===String(item.id)}
                hasTVPreferredFocus={(!isNativeTV||initialFocus)&&(detail?.source === item.source&&String(detail?.id)===String(item.id))}
                  onFocus={()=>{if(isNativeTV)setInitialFocus(false);}}
                style={styles.sourceItem}
                textStyle={styles.sourceItemText}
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
  sourceList: {
    justifyContent: "flex-start",
  },
  sourceItem: {
    paddingVertical: 2,
    margin: 4,
    marginLeft: 10,
    marginRight: 8,
    width: "46%",
  },
  sourceItemText: {
    fontSize: isNativeTV?22:14,
  },
});

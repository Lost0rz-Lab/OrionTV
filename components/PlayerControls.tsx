import React,{useEffect,useRef,useState} from "react";
import {isNativeTV} from "@/components/tv/TVFocusGate";
import { View, Text, StyleSheet, Pressable, TVFocusGuideView } from "react-native";
import { Pause, Play, SkipForward, List, Tv, ArrowDownToDot, ArrowUpFromDot, Gauge } from "lucide-react-native";
import { ThemedText } from "@/components/ThemedText";
import { MediaButton } from "@/components/MediaButton";

import usePlayerStore from "@/stores/playerStore";


interface PlayerControlsProps {
  showControls: boolean;
  setShowControls: (show: boolean) => void;
  onProgressFocus?: (focused:boolean)=>void;
}

export const PlayerControls: React.FC<PlayerControlsProps> = ({ showControls, setShowControls, onProgressFocus }) => {
  const modalOpen=usePlayerStore(s=>s.showEpisodeModal||s.showSourceModal||s.showSpeedModal);
  const [preferred,setPreferred]=useState<string|null>("play");
  const lastFocused=useRef("play"),wasModal=useRef(false),modalReturn=useRef("play");
  useEffect(()=>{
    if(!wasModal.current&&modalOpen){modalReturn.current=lastFocused.current;setPreferred(null);}
    if(wasModal.current&&!modalOpen)setPreferred(modalReturn.current);
    if(modalOpen)onProgressFocus?.(false);
    wasModal.current=modalOpen;
  },[modalOpen,onProgressFocus]);
  useEffect(()=>()=>onProgressFocus?.(false),[onProgressFocus]);
  const focusProps=(key:string)=>isNativeTV?{
    focusable:true,hasTVPreferredFocus:preferred===key&&!modalOpen,
    onFocus:()=>{if(modalOpen)return;lastFocused.current=key;setPreferred(null);onProgressFocus?.(key==="progress");},
    onBlur:()=>{if(key==="progress")onProgressFocus?.(false);},
  }:{};
  const FocusContainer=isNativeTV?TVFocusGuideView:View;
  const currentEpisodeIndex=usePlayerStore(s=>s.currentEpisodeIndex);
  const episodes=usePlayerStore(s=>s.episodes);
  const status=usePlayerStore(s=>s.status);
  const isSeeking=usePlayerStore(s=>s.isSeeking);
  const seekPosition=usePlayerStore(s=>s.seekPosition);
  const progressPosition=usePlayerStore(s=>s.progressPosition);
  const playbackRate=usePlayerStore(s=>s.playbackRate);
  const togglePlayPause=usePlayerStore(s=>s.togglePlayPause);
  const playEpisode=usePlayerStore(s=>s.playEpisode);
  const setShowEpisodeModal=usePlayerStore(s=>s.setShowEpisodeModal);
  const setShowSourceModal=usePlayerStore(s=>s.setShowSourceModal);
  const setShowSpeedModal=usePlayerStore(s=>s.setShowSpeedModal);
  const setIntroEndTime=usePlayerStore(s=>s.setIntroEndTime);
  const setOutroStartTime=usePlayerStore(s=>s.setOutroStartTime);
  const introEndTime=usePlayerStore(s=>s.introEndTime);
  const outroStartTime=usePlayerStore(s=>s.outroStartTime);

  const detail=usePlayerStore(s=>s.playbackDetail);

  const videoTitle = detail?.title || "";
  const currentEpisode = episodes[currentEpisodeIndex];
  const currentEpisodeTitle = currentEpisode?.title;
  const currentSourceName = detail?.source_name;
  const hasNextEpisode = currentEpisodeIndex < (episodes.length || 0) - 1;

  const formatTime = (milliseconds: number) => {
    if (!milliseconds) return "00:00";
    const totalSeconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  const onPlayNextEpisode = () => {
    if (hasNextEpisode) {
      playEpisode(currentEpisodeIndex + 1);
    }
  };

  return (
    <FocusContainer style={[styles.controlsOverlay,isNativeTV&&styles.tvOverlay]} {...(isNativeTV?{autoFocus:true,trapFocusUp:true,trapFocusDown:true,trapFocusLeft:true,trapFocusRight:true}:{})}>
      <View style={styles.topControls}>
        <Text style={[styles.controlTitle,isNativeTV&&styles.tvTitle]}>
          {videoTitle} {currentEpisodeTitle ? `- ${currentEpisodeTitle}` : ""}{" "}
          {currentSourceName ? `(${currentSourceName})` : ""}
        </Text>
      </View>

      <View style={styles.bottomControlsContainer}>
        <FocusContainer style={[styles.progressBarContainer,isNativeTV&&styles.tvProgress]} {...(isNativeTV?{autoFocus:true,trapFocusLeft:true,trapFocusRight:true}:{})}>
          <View style={styles.progressBarBackground} />
          <View
            style={[
              styles.progressBarFilled,
              {
                width: `${(isSeeking ? seekPosition : progressPosition) * 100}%`,
              },
            ]}
          />
          <Pressable {...focusProps("progress")} accessibilityLabel="播放进度，左右键调整" style={({focused})=>[styles.progressBarTouchable,isNativeTV&&styles.tvProgressTarget,isNativeTV&&focused&&styles.tvProgressFocused]} />
        </FocusContainer>

        <ThemedText style={{ color: "white", marginTop: 5,...(isNativeTV?{fontSize:24,lineHeight:30}:{}) }}>
          {status?.isLoaded
            ? `${formatTime(status.positionMillis)} / ${formatTime(status.durationMillis || 0)}`
            : "00:00 / 00:00"}
        </ThemedText>

        <FocusContainer style={[styles.bottomControls,isNativeTV&&styles.tvButtons]} {...(isNativeTV?{autoFocus:true,trapFocusLeft:true,trapFocusRight:true}:{})}>
          <MediaButton {...focusProps("intro")} label="片头" onPress={setIntroEndTime} timeLabel={introEndTime ? formatTime(introEndTime) : undefined}>
            <ArrowDownToDot color="white" size={isNativeTV?32:24} />
          </MediaButton>

          <MediaButton hasTVPreferredFocus={!isNativeTV&&showControls} {...focusProps("play")} label={status?.isLoaded&&status.isPlaying?"暂停":"播放"} onPress={togglePlayPause}>
            {status?.isLoaded && status.isPlaying ? (
              <Pause color="white" size={isNativeTV?32:24} />
            ) : (
              <Play color="white" size={isNativeTV?32:24} />
            )}
          </MediaButton>

          <MediaButton {...focusProps("next")} label="下一集" onPress={onPlayNextEpisode} disabled={!hasNextEpisode}>
            <SkipForward color={hasNextEpisode ? "white" : "#666"} size={isNativeTV?32:24} />
          </MediaButton>

          <MediaButton {...focusProps("outro")} label="片尾" onPress={setOutroStartTime} timeLabel={outroStartTime ? formatTime(outroStartTime) : undefined}>
            <ArrowUpFromDot color="white" size={isNativeTV?32:24} />
          </MediaButton>

          <MediaButton {...focusProps("episodes")} label="选集" onPress={() => setShowEpisodeModal(true)}>
            <List color="white" size={isNativeTV?32:24} />
          </MediaButton>

          <MediaButton {...focusProps("speed")} label="倍速" onPress={() => setShowSpeedModal(true)} timeLabel={playbackRate !== 1.0 ? `${playbackRate}x` : undefined}>
            <Gauge color="white" size={isNativeTV?32:24} />
          </MediaButton>

          <MediaButton {...focusProps("source")} label="换源" onPress={() => setShowSourceModal(true)}>
            <Tv color="white" size={isNativeTV?32:24} />
          </MediaButton>
        </FocusContainer>
      </View>
    </FocusContainer>
  );
};

const styles = StyleSheet.create({
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
    justifyContent: "space-between",
    padding: 20,
  },
  tvOverlay:{paddingHorizontal:"5%",paddingVertical:48,zIndex:20},
  tvTitle:{fontSize:30},
  tvProgress:{height:32,justifyContent:"center"},
  tvProgressTarget:{height:48,top:-8,borderWidth:2,borderColor:"transparent",borderRadius:8},
  tvProgressFocused:{borderColor:"#fff",backgroundColor:"rgba(255,255,255,0.15)"},
  tvButtons:{flexWrap:"nowrap",gap:16,marginTop:24},
  topControls: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  controlTitle: {
    color: "white",
    fontSize: 16,
    fontWeight: "bold",
    flex: 1,
    textAlign: "center",
    marginHorizontal: 10,
  },
  bottomControlsContainer: {
    width: "100%",
    alignItems: "center",
  },
  bottomControls: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    marginTop: 15,
  },
  progressBarContainer: {
    width: "100%",
    height: 8,
    position: "relative",
    marginTop: 10,
  },
  progressBarBackground: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: "rgba(255, 255, 255, 0.3)",
    borderRadius: 4,
  },
  progressBarFilled: {
    position: "absolute",
    left: 0,
    height: 8,
    backgroundColor: "#fff",
    borderRadius: 4,
  },
  progressBarTouchable: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 30,
    top: -10,
    zIndex: 10,
  },
  controlButton: {
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  topRightContainer: {
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 44, // Match TouchableOpacity default size for alignment
  },
  resolutionText: {
    color: "white",
    fontSize: 16,
    fontWeight: "bold",
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
});

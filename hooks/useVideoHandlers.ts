import { useCallback, RefObject, useMemo,useRef } from 'react';
import { Video, ResizeMode,AVPlaybackStatus } from 'expo-av';
import {initializePlayback} from '@/utils/initializePlayback';
import {AppState} from 'react-native';
import Toast from 'react-native-toast-message';
import usePlayerStore from '@/stores/playerStore';
import { api, ORION_USER_AGENT } from '@/services/api';

interface UseVideoHandlersProps {
  videoRef: RefObject<Video>;
  currentEpisode: { url: string; title: string } | undefined;
  initialPosition: number|undefined;
  introEndTime?: number;
  playbackRate: number;
  handlePlaybackStatusUpdate: (status: any) => void;
  deviceType: string;
  detail?: { poster?: string };
}

export const useVideoHandlers = ({
  videoRef,
  currentEpisode,
  initialPosition,
  introEndTime,
  playbackRate,
  handlePlaybackStatusUpdate,
  deviceType,
  detail,
}: UseVideoHandlersProps) => {
  
  const generation=usePlayerStore(s=>s.playbackGeneration),episodeIndex=usePlayerStore(s=>s.currentEpisodeIndex);
  const active=useCallback(()=>{const s=usePlayerStore.getState();return s.isPlaybackCurrent()&&s.playbackGeneration===generation&&s.currentEpisodeIndex===episodeIndex&&s.episodes[episodeIndex]?.url===currentEpisode?.url;},[generation,episodeIndex,currentEpisode?.url]);
  const initialized=useRef<{generation:number;video:Video;ready:boolean}|null>(null);
  const onLoad = useCallback(async (loaded:AVPlaybackStatus) => {
    if(!active())return;const video=videoRef.current;if(!video)return;
    if(initialized.current?.generation===generation&&initialized.current.video===video)return;
    const attempt={generation,video,ready:false};initialized.current=attempt;
    console.info(`[PERF] Video onLoad - video ready to play`);
    
    try {
      const current=()=>active()&&videoRef.current===video;
      const foreground=()=>AppState.currentState==="active"||AppState.currentState==null;
      const status=await initializePlayback(video,loaded,initialPosition??introEndTime??0,current,foreground);
      if(!status||!current())return;
      attempt.ready=true;
      usePlayerStore.setState({isLoading:false});
      handlePlaybackStatusUpdate(status);
      console.info("[PERF] Video initialization complete");
    } catch (error) {
      console.warn(`[AUTOPLAY] Failed to auto-play after onLoad:`, error);
      // 即使自动播放失败，也要设置加载完成状态
      if(active()&&videoRef.current===video)usePlayerStore.getState().failPlayback(generation,"播放器初始化失败，请重试");
      // 不显示错误提示，因为自动播放失败是常见且预期的情况
    }
  }, [videoRef, initialPosition, introEndTime,active,generation,handlePlaybackStatusUpdate]);

  const onLoadStart = useCallback(() => {
    if (!currentEpisode?.url||!active()) return;
    
    console.info(`[PERF] Video onLoadStart - starting to load video: [redacted media URL]`);
    usePlayerStore.setState({ isLoading: true });
  }, [currentEpisode?.url,active]);

  const onError = useCallback((error: any) => {
    if (!currentEpisode?.url||!active()) return;
    
    console.error(`[ERROR] Video playback error:`, error);
    
    // 检测SSL证书错误和其他网络错误
    const errorString = (error as any)?.error?.toString() || error?.toString() || '';
    const isSSLError = errorString.includes('SSLHandshakeException') || 
                      errorString.includes('CertPathValidatorException') ||
                      errorString.includes('Trust anchor for certification path not found');
    const isNetworkError = errorString.includes('HttpDataSourceException') ||
                         errorString.includes('IOException') ||
                         errorString.includes('SocketTimeoutException');
    
    if (isSSLError) {
      console.error(`[SSL_ERROR] SSL certificate validation failed for URL: [redacted media URL]`);
      Toast.show({ 
        type: "error", 
        text1: "SSL证书错误，正在处理播放错误...",
        text2: "请稍候"
      });
      usePlayerStore.getState().handleVideoError('ssl', currentEpisode.url);
    } else if (isNetworkError) {
      console.error(`[NETWORK_ERROR] Network connection failed for URL: [redacted media URL]`);
      Toast.show({ 
        type: "error", 
        text1: "网络连接失败，正在处理播放错误...",
        text2: "请稍候"
      });
      usePlayerStore.getState().handleVideoError('network', currentEpisode.url);
    } else {
      console.error(`[VIDEO_ERROR] Other video error for URL: [redacted media URL]`);
      Toast.show({ 
        type: "error", 
        text1: "视频播放失败，正在处理播放错误...",
        text2: "请稍候"
      });
      usePlayerStore.getState().handleVideoError('other', currentEpisode.url);
    }
  }, [currentEpisode?.url,active]);

  // 优化的Video组件props
  const videoProps = useMemo(() => ({
    source: { uri: currentEpisode?.url || '', headers: api.getPlaybackHeaders(currentEpisode?.url || '') || (api.isLibreTV ? { "User-Agent": ORION_USER_AGENT } : undefined) },
    posterSource: api.getImageSource(detail?.poster ?? ""),
    resizeMode: ResizeMode.CONTAIN,
    rate: playbackRate,
    onPlaybackStatusUpdate: (status:any)=>{if(active()&&initialized.current?.generation===generation&&initialized.current.video===videoRef.current&&initialized.current.ready)handlePlaybackStatusUpdate(status);},
    onLoad,
    onLoadStart,
    onError,
    useNativeControls: deviceType !== 'tv',
    // Playback is started imperatively only after positioning; do not drive shouldPlay on rerenders.
  }), [
    currentEpisode?.url,
    generation,videoRef,
    detail?.poster,
    playbackRate,
    handlePlaybackStatusUpdate,
    active,
    onLoad,
    onLoadStart,
    onError,
    deviceType,
  ]);

  return {
    onLoad,
    onLoadStart,
    onError,
    videoProps,
  };
};
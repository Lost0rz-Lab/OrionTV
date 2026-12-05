import { create } from "zustand";
import Toast from "react-native-toast-message";
import { AVPlaybackStatus, Video } from "expo-av";
import { RefObject } from "react";
import { PlayRecord, PlayRecordManager, PlayerSettingsManager } from "@/services/storage";
import useDetailStore, { episodesSelectorBySource } from "./detailStore";
import { directEpisode, type DirectSample } from "@/services/directBenchmark";
import { api } from "@/services/api";
import { readSelectionHandoff } from "@/services/tvSelectionHandoff";
import { exactPlaybackIdentity, exactPlaybackEpisodes } from "@/utils/tvSourcePolicy";
import { sameSourceWork } from "@/utils/tvMediaIdentity";
import { storageConfig } from "@/services/storageConfig";
import type { SearchResultWithResolution } from "./detailStore";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("PlayerStore");

interface Episode {
  url: string;
  title: string;
  fallbackUrl?: string;
}

type PlaybackTarget = { source: string; id: string; title: string; episodeIndex: number; position?: number };

interface PlayerState {
  playbackTarget: PlaybackTarget | null;
  isPlaybackScopeCurrent: () => boolean;
  retryPlayback: () => Promise<void>;
  switchPlaybackSource: (targetSource: SearchResultWithResolution) => Promise<void>;
  playbackDetail: SearchResultWithResolution | null;
  playbackSources: SearchResultWithResolution[];
  playbackSamples: Record<string, DirectSample>;
  playbackGeneration: number;
  playbackScope: string;
  playbackError: string | null;
  lastLoadedStatus: Extract<AVPlaybackStatus, { isLoaded: true }> | null;
  failPlayback: (generation: number, message: string) => void;
  isPlaybackCurrent: () => boolean;
  videoRef: RefObject<Video> | null;
  currentEpisodeIndex: number;
  episodes: Episode[];
  status: AVPlaybackStatus | null;
  isLoading: boolean;
  showControls: boolean;
  showEpisodeModal: boolean;
  showSourceModal: boolean;
  showSpeedModal: boolean;
  showNextEpisodeOverlay: boolean;
  isSeeking: boolean;
  seekPosition: number;
  seekDeltaMillis: number;
  progressPosition: number;
  initialPosition: number | undefined;
  playbackRate: number;
  introEndTime?: number;
  outroStartTime?: number;
  setVideoRef: (ref: RefObject<Video>) => void;
  loadVideo: (options: {
    source: string;
    id: string;
    title: string;
    episodeIndex: number;
    position?: number;
    playbackToken?: string;
    fromPlayback?: boolean;
    refreshExact?: boolean;
  }) => Promise<void>;
  playEpisode: (index: number) => void;
  togglePlayPause: () => void;
  seek: (duration: number) => void;
  handlePlaybackStatusUpdate: (newStatus: AVPlaybackStatus) => void;
  setLoading: (loading: boolean) => void;
  setShowControls: (show: boolean) => void;
  setShowEpisodeModal: (show: boolean) => void;
  setShowSourceModal: (show: boolean) => void;
  setShowSpeedModal: (show: boolean) => void;
  setShowNextEpisodeOverlay: (show: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setIntroEndTime: () => void;
  setOutroStartTime: () => void;
  reset: () => void;
  _seekTimeout?: NodeJS.Timeout;
  _isRecordSaveThrottled: boolean;
  _savePlayRecord: (updates?: Partial<PlayRecord>, options?: { immediate?: boolean }) => void;
  handleVideoError: (errorType: "ssl" | "network" | "other", failedUrl: string) => Promise<void>;
}

const scopeKey = () => JSON.stringify([api.sessionScopeKey, storageConfig.scope, storageConfig.getStorageType()]);
let playbackController: AbortController | null = null;
let recordTimer: ReturnType<typeof setTimeout> | undefined;
let bufferingSince: number | null = null;

const snapshot = (item: SearchResultWithResolution): SearchResultWithResolution => ({
  ...item,
  episodes: [...item.episodes],
  directEpisodes: item.directEpisodes ? [...item.directEpisodes] : undefined,
});

const usePlayerStore = create<PlayerState>((set, get) => ({
  videoRef: null,
  playbackTarget: null,
  playbackDetail: null,
  playbackSources: [],
  playbackSamples: {},
  playbackGeneration: 0,
  playbackScope: "",
  playbackError: null,
  lastLoadedStatus: null,
  episodes: [],
  currentEpisodeIndex: -1,
  status: null,
  isLoading: true,
  showControls: false,
  showEpisodeModal: false,
  showSourceModal: false,
  showSpeedModal: false,
  showNextEpisodeOverlay: false,
  isSeeking: false,
  seekPosition: 0,
  seekDeltaMillis: 0,
  progressPosition: 0,
  initialPosition: 0,
  playbackRate: 1.0,
  introEndTime: undefined,
  outroStartTime: undefined,
  _seekTimeout: undefined,
  _isRecordSaveThrottled: false,

  isPlaybackScopeCurrent: () => get().playbackScope === scopeKey(),
  isPlaybackCurrent: () => get().isPlaybackScopeCurrent() && !!get().playbackDetail && !get().playbackError,
  retryPlayback: async () => {
    const s = get(),
      target = s.playbackTarget;
    if (!target || !s.isPlaybackScopeCurrent()) return;
    await s.loadVideo({ ...target, fromPlayback: true, refreshExact: true });
  },
  switchPlaybackSource: async (targetSource) => {
    const s = get();
    if (!targetSource || !s.isPlaybackScopeCurrent()) return;
    const probeEpisode = Math.max(0, s.currentEpisodeIndex >= 0 ? s.currentEpisodeIndex : s.playbackTarget?.episodeIndex || 0);
    if (!targetSource.episodes[probeEpisode]) return;
    if (!api.isLibreTV) void useDetailStore.getState().setDetail(targetSource);
    const sameEpisodeCount = !s.playbackDetail || targetSource.episodes.length === s.playbackDetail.episodes.length;
    const resumePos = sameEpisodeCount
      ? s.status?.isLoaded
        ? s.status.positionMillis
        : s.lastLoadedStatus?.positionMillis ?? s.playbackTarget?.position ?? s.initialPosition
      : 0;
    await s.loadVideo({
      source: targetSource.source,
      id: String(targetSource.id),
      episodeIndex: probeEpisode,
      title: targetSource.title,
      position: resumePos,
      fromPlayback: api.isLibreTV,
    });
  },
  failPlayback: (generation, message) => {
    if (get().playbackGeneration !== generation) return;
    const old = get(),
      target = old.playbackTarget,
      status = old.lastLoadedStatus;
    bufferingSince = null;
    get()._savePlayRecord({}, { immediate: true });
    if (target && status && old.isPlaybackScopeCurrent()) set({ playbackTarget: { ...target, position: status.positionMillis } });
    playbackController?.abort();
    playbackController = null;
    if (recordTimer !== undefined) clearTimeout(recordTimer);
    recordTimer = undefined;
    if (get()._seekTimeout) clearTimeout(get()._seekTimeout);
    set({
      playbackGeneration: generation + 1,
      playbackError: message,
      isLoading: false,
      status: null,
      lastLoadedStatus: null,
      _seekTimeout: undefined,
      isSeeking: false,
      seekDeltaMillis: 0,
      _isRecordSaveThrottled: false,
    });
  },
  setVideoRef: (ref) => set({ videoRef: ref }),

  loadVideo: async ({ source, id, episodeIndex, position, title, playbackToken, fromPlayback, refreshExact }) => {
    get()._savePlayRecord({}, { immediate: true });
    playbackController?.abort();
    bufferingSince = null;
    if (recordTimer !== undefined) clearTimeout(recordTimer);
    recordTimer = undefined;
    if (get()._seekTimeout) clearTimeout(get()._seekTimeout);
    const controller = new AbortController();
    playbackController = controller;
    const generation = get().playbackGeneration + 1,
      scope = scopeKey();
    const current = () => !controller.signal.aborted && get().playbackGeneration === generation && scopeKey() === scope;
    const previous = get();
    set({
      playbackTarget: null,
      playbackGeneration: generation,
      playbackScope: scope,
      playbackError: null,
      playbackDetail: null,
      playbackSources: [],
      playbackSamples: fromPlayback && previous.playbackScope === scope ? previous.playbackSamples : {},
      episodes: [],
      status: null,
      lastLoadedStatus: null,
      isLoading: true,
      _isRecordSaveThrottled: false,
      _seekTimeout: undefined,
      isSeeking: false,
      seekDeltaMillis: 0,
      progressPosition: 0,
      seekPosition: 0,
    });
    if (api.isLibreTV) {
      try {
        const handoff = readSelectionHandoff(playbackToken, "play", source, id, title);
        const prior = fromPlayback && previous.playbackScope === scope ? previous.playbackSources : [];
        const priorSamples = fromPlayback && previous.playbackScope === scope ? previous.playbackSamples : {};
        const priorSelected = prior.some((x) => exactPlaybackIdentity(x, source, id, title));
        const verifiedRetry =
          !!refreshExact &&
          fromPlayback &&
          previous.playbackScope === scope &&
          exactPlaybackIdentity(previous.playbackTarget, source, id, title) &&
          previous.playbackTarget?.episodeIndex === episodeIndex;
        if (refreshExact && !verifiedRetry) throw Error("影片选择已失效，请返回详情重新选择");
        if (playbackToken && !handoff && !priorSelected) throw Error("影片选择已失效，请返回详情重新选择");
        const resolvedSamples = handoff?.samples || priorSamples;
        set({ playbackTarget: { source, id, title, episodeIndex, position }, playbackSamples: resolvedSamples });
        const candidates = handoff ? [handoff.selected, ...handoff.items] : priorSelected ? prior : [];
        let selected = refreshExact ? undefined : candidates.find((x) => exactPlaybackIdentity(x, source, id, title) && x.episodes.length > 0);
        if (!selected) {
          const data = await api.getVideoDetail(source, id, controller.signal);
          if (!current()) return;
          if (!exactPlaybackIdentity(data, source, id, title)) throw Error("影片身份不一致");
          selected = { ...data, year: data.year || "", episodes: data.episodes || [] };
        }
        if (!Number.isInteger(episodeIndex) || episodeIndex < 0 || !selected.episodes[episodeIndex]) throw Error("当前剧集不可用");
        const detail = snapshot(selected),
          compatible = candidates.filter((x) => !exactPlaybackIdentity(x, source, id, title) && sameSourceWork(x, detail) && x.episodes.length > 0);
        const bySource = new Map<string, Set<string>>();
        for (const x of [detail, ...compatible]) {
          const ids = bySource.get(x.source) || new Set<string>();
          ids.add(String(x.id));
          bySource.set(x.source, ids);
        }
        const sources = [
          detail,
          ...(Array.from(bySource.values()).some((ids) => ids.size > 1) ? [] : compatible.filter((x) => x.source !== detail.source).map(snapshot)),
        ];
        const unique = Array.from(new Map(sources.map((x) => [x.source + ":" + x.id, x])).values());
        const explicit = typeof position === "number" && Number.isFinite(position) && position >= 0;
        const [record, settings] = explicit
          ? ([null, await PlayerSettingsManager.get(source, id).catch(() => null)] as const)
          : await PlayRecordManager.getWithSettings(source, id).catch(() => [null, null] as const);
        if (!current()) return;
        set({
          playbackDetail: detail,
          playbackSources: unique,
          playbackSamples: resolvedSamples,
          currentEpisodeIndex: episodeIndex,
          initialPosition: explicit ? position : record?.index === episodeIndex + 1 ? (record.play_time || 0) * 1000 : undefined,
          playbackRate: settings?.playbackRate || 1,
          introEndTime: record?.introEndTime ?? settings?.introEndTime,
          outroStartTime: record?.outroStartTime ?? settings?.outroStartTime,
          episodes: detail.episodes.map((ep, index) => {
            const direct = directEpisode(detail, index);
            return { url: direct || ep, fallbackUrl: direct ? ep : undefined, title: `第 ${index + 1} 集` };
          }),
          isLoading: true,
        });
      } catch (e) {
        if (current()) set({ isLoading: false, playbackError: e instanceof Error ? e.message : "播放加载失败" });
      }
      return;
    }

    const perfStart = performance.now();
    logger.info(`[PERF] PlayerStore.loadVideo START - source: ${source}, id: ${id}, title: ${title}`);

    let detail = useDetailStore.getState().detail;
    let episodes: string[] = [];

    if (api.isLibreTV) {
      episodes = exactPlaybackEpisodes(detail, source, id, title);
    } else if (detail && detail.source) {
      episodes = episodesSelectorBySource(detail.source)(useDetailStore.getState());
    } else {
      episodes = episodesSelectorBySource(source)(useDetailStore.getState());
    }

    set({ isLoading: true });

    const needsDetailInit =
      !detail || !episodes || episodes.length === 0 || detail.title !== title || (api.isLibreTV && !exactPlaybackIdentity(detail, source, id, title));

    if (needsDetailInit) {
      await useDetailStore.getState().init(title, source, id);
      if (!current()) return;
      detail = useDetailStore.getState().detail;
      if (!detail) {
        set({ isLoading: false });
        return;
      }
      episodes = api.isLibreTV ? exactPlaybackEpisodes(detail, source, id, title) : episodesSelectorBySource(detail.source)(useDetailStore.getState());
      if (api.isLibreTV && !episodes.length) {
        set({ isLoading: false, episodes: [] });
        return;
      }
      if (!episodes || episodes.length === 0) {
        const detailStoreState = useDetailStore.getState();
        const sourceWithEpisodes = detailStoreState.searchResults.find((r) => r.episodes && r.episodes.length > 0);
        if (sourceWithEpisodes) {
          episodes = sourceWithEpisodes.episodes;
          detail = sourceWithEpisodes;
        } else {
          set({ isLoading: false });
          return;
        }
      }
    } else if (detail && detail.source && detail.source !== source) {
      episodes = episodesSelectorBySource(detail.source)(useDetailStore.getState());
      if (!episodes || episodes.length === 0) {
        episodes = episodesSelectorBySource(source)(useDetailStore.getState());
      }
    }

    if (api.isLibreTV) {
      episodes = exactPlaybackEpisodes(detail, source, id, title);
      if (!Number.isInteger(episodeIndex) || episodeIndex < 0 || !episodes[episodeIndex]) {
        set({ isLoading: false, episodes: [] });
        return;
      }
    }
    if (!detail || !episodes || episodes.length === 0) {
      set({ isLoading: false });
      return;
    }

    try {
      const playRecord = await PlayRecordManager.get(detail.source, detail.id.toString());
      const playerSettings = await PlayerSettingsManager.get(detail.source, detail.id.toString());
      if (!current()) return;

      const initialPositionFromRecord = playRecord?.index === episodeIndex + 1 && playRecord.play_time ? playRecord.play_time * 1000 : 0;
      const savedPlaybackRate = playerSettings?.playbackRate || 1.0;

      const mappedEpisodes = episodes.map((ep, index) => ({
        url: detail && detail.episodes[index] === ep ? directEpisode(detail, index) || ep : ep,
        fallbackUrl: detail && detail.episodes[index] === ep && directEpisode(detail, index) ? ep : undefined,
        title: `第 ${index + 1} 集`,
      }));

      set({
        isLoading: false,
        currentEpisodeIndex: episodeIndex,
        initialPosition: position ?? initialPositionFromRecord,
        playbackRate: savedPlaybackRate,
        playbackDetail: snapshot(detail),
        playbackSources: useDetailStore.getState().searchResults.map(snapshot),
        episodes: mappedEpisodes,
        introEndTime: playRecord?.introEndTime || playerSettings?.introEndTime,
        outroStartTime: playRecord?.outroStartTime || playerSettings?.outroStartTime,
      });

      const perfEnd = performance.now();
      logger.info(`[PERF] PlayerStore.loadVideo COMPLETE - total time: ${(perfEnd - perfStart).toFixed(2)}ms`);
    } catch (error) {
      logger.debug("Failed to load play record", error);
      if (current()) set({ isLoading: false });
    }
  },

  playEpisode: async (index) => {
    const { episodes } = get();
    if (get().isPlaybackCurrent() && index >= 0 && index < episodes.length && index !== get().currentEpisodeIndex) {
      bufferingSince = null;
      get()._savePlayRecord({}, { immediate: true });
      if (recordTimer !== undefined) clearTimeout(recordTimer);
      recordTimer = undefined;
      if (get()._seekTimeout) clearTimeout(get()._seekTimeout);
      set({
        playbackTarget: get().playbackTarget ? { ...get().playbackTarget!, episodeIndex: index, position: 0 } : null,
        playbackGeneration: get().playbackGeneration + 1,
        lastLoadedStatus: null,
        _isRecordSaveThrottled: false,
        _seekTimeout: undefined,
        isSeeking: false,
        seekDeltaMillis: 0,
        playbackError: null,
        isLoading: true,
        currentEpisodeIndex: index,
        status: null,
        showNextEpisodeOverlay: false,
        initialPosition: 0,
        progressPosition: 0,
        seekPosition: 0,
      });
    }
  },

  togglePlayPause: async () => {
    const { status, videoRef } = get();
    if (status?.isLoaded) {
      try {
        if (status.isPlaying) {
          await videoRef?.current?.pauseAsync();
        } else {
          await videoRef?.current?.playAsync();
        }
      } catch (error) {
        logger.debug("Failed to toggle play/pause:", error);
        Toast.show({ type: "error", text1: "操作失败" });
      }
    }
  },

  seek: async (duration) => {
    const { status, videoRef, playbackGeneration } = get();
    const instance = videoRef?.current;
    if (!instance || !get().isPlaybackCurrent() || !status?.isLoaded || !status.durationMillis) return;

    const newPosition = Math.max(0, Math.min(status.positionMillis + duration, status.durationMillis));
    try {
      await instance.setPositionAsync(newPosition);
    } catch (error) {
      logger.debug("Failed to seek video:", error);
      Toast.show({ type: "error", text1: "快进/快退失败" });
    }

    if (get().playbackGeneration !== playbackGeneration || !get().isPlaybackCurrent() || get().videoRef?.current !== instance) return;
    const prevDelta = get().isSeeking ? get().seekDeltaMillis : 0;
    set({
      isSeeking: true,
      seekPosition: newPosition / status.durationMillis,
      seekDeltaMillis: prevDelta + duration,
    });

    if (get()._seekTimeout) {
      clearTimeout(get()._seekTimeout);
    }
    const timeoutId = setTimeout(() => {
      if (get().playbackGeneration === playbackGeneration) set({ isSeeking: false, seekDeltaMillis: 0 });
    }, 1000);
    set({ _seekTimeout: timeoutId });
  },

  setIntroEndTime: () => {
    const { status, introEndTime: existingIntroEndTime } = get();
    const detail = get().playbackDetail;
    if (!status?.isLoaded || !detail) return;

    if (existingIntroEndTime) {
      set({ introEndTime: undefined });
      get()._savePlayRecord({ introEndTime: undefined }, { immediate: true });
      Toast.show({ type: "info", text1: "已清除片头时间" });
    } else {
      const newIntroEndTime = status.positionMillis;
      set({ introEndTime: newIntroEndTime });
      get()._savePlayRecord({ introEndTime: newIntroEndTime }, { immediate: true });
      Toast.show({ type: "success", text1: "设置成功", text2: "片头时间已记录。" });
    }
  },

  setOutroStartTime: () => {
    const { status, outroStartTime: existingOutroStartTime } = get();
    const detail = get().playbackDetail;
    if (!status?.isLoaded || !detail) return;

    if (existingOutroStartTime) {
      set({ outroStartTime: undefined });
      get()._savePlayRecord({ outroStartTime: undefined }, { immediate: true });
      Toast.show({ type: "info", text1: "已清除片尾时间" });
    } else {
      if (!status.durationMillis) return;
      const newOutroStartTime = status.durationMillis - status.positionMillis;
      set({ outroStartTime: newOutroStartTime });
      get()._savePlayRecord({ outroStartTime: newOutroStartTime }, { immediate: true });
      Toast.show({ type: "success", text1: "设置成功", text2: "片尾时间已记录。" });
    }
  },

  _savePlayRecord: (updates = {}, options = {}) => {
    const { immediate = false } = options;
    if (!immediate) {
      if (get()._isRecordSaveThrottled) {
        return;
      }
      set({ _isRecordSaveThrottled: true });
      recordTimer = setTimeout(() => {
        recordTimer = undefined;
        set({ _isRecordSaveThrottled: false });
      }, 10000);
    }

    const { playbackDetail: detail, playbackScope, currentEpisodeIndex, episodes, lastLoadedStatus: status } = get();
    if (detail && playbackScope === scopeKey() && status?.isLoaded && currentEpisodeIndex >= 0 && episodes[currentEpisodeIndex]) {
      void PlayRecordManager.save(detail.source, detail.id.toString(), {
        title: detail.title,
        cover: detail.poster || "",
        index: currentEpisodeIndex + 1,
        total_episodes: episodes.length,
        play_time: Math.floor(status.positionMillis / 1000),
        total_time: status.durationMillis ? Math.floor(status.durationMillis / 1000) : 0,
        source_name: detail.source_name,
        year: detail.year || "",
        ...updates,
      }).catch((error) => logger.warn("Playback record write failed", error));
    }
  },

  handlePlaybackStatusUpdate: (newStatus) => {
    if (!get().isPlaybackCurrent()) return;
    if (!newStatus.isLoaded) {
      if (newStatus.error) {
        logger.debug(`Playback Error: ${newStatus.error}`);
      }
      set({ status: newStatus });
      return;
    }

    const { currentEpisodeIndex, episodes, outroStartTime, playEpisode, isSeeking, showEpisodeModal, showSourceModal, showSpeedModal } = get();
    const duration = newStatus.durationMillis,
      progressPosition = duration ? newStatus.positionMillis / duration : 0;
    const hasNext = currentEpisodeIndex < episodes.length - 1;
    const modalOpen = showEpisodeModal || showSourceModal || showSpeedModal;

    if (newStatus.isPlaying && !newStatus.isBuffering) {
      bufferingSince = null;
    } else if (newStatus.isBuffering && !newStatus.isPlaying && !isSeeking && !modalOpen) {
      if (bufferingSince === null) bufferingSince = Date.now();
      else if (Date.now() - bufferingSince >= 12000) {
        const currentEp = episodes[currentEpisodeIndex];
        if (currentEp?.fallbackUrl && currentEp.fallbackUrl !== currentEp.url) {
          bufferingSince = null;
          void get().handleVideoError("network", currentEp.url);
          return;
        }
      }
    }

    const advance =
      hasNext &&
      !isSeeking &&
      !modalOpen &&
      (newStatus.didJustFinish || !!(outroStartTime && duration && newStatus.positionMillis >= duration - outroStartTime));
    set({
      status: newStatus,
      lastLoadedStatus: newStatus,
      progressPosition,
      showNextEpisodeOverlay: !!duration && progressPosition > 0.95 && hasNext && !outroStartTime && !modalOpen,
    });
    if (advance) {
      playEpisode(currentEpisodeIndex + 1);
      return;
    }
    if (duration) get()._savePlayRecord();
  },

  setLoading: (loading) => set({ isLoading: loading }),
  setShowControls: (show) => set({ showControls: show }),
  setShowEpisodeModal: (show) => set({ showEpisodeModal: show }),
  setShowSourceModal: (show) => set({ showSourceModal: show }),
  setShowSpeedModal: (show) => set({ showSpeedModal: show }),
  setShowNextEpisodeOverlay: (show) => set({ showNextEpisodeOverlay: show }),

  setPlaybackRate: async (rate) => {
    const { videoRef, playbackGeneration } = get();
    const instance = videoRef?.current;
    if (!instance || !get().isPlaybackCurrent()) return;
    const detail = get().playbackDetail;

    try {
      await instance.setRateAsync(rate, true);
      if (get().playbackGeneration !== playbackGeneration || !get().isPlaybackCurrent() || get().videoRef?.current !== instance) return;
      set({ playbackRate: rate });

      if (detail) {
        await PlayerSettingsManager.save(detail.source, detail.id.toString(), { playbackRate: rate });
      }
    } catch (error) {
      logger.debug("Failed to set playback rate:", error);
    }
  },

  reset: () => {
    get()._savePlayRecord({}, { immediate: true });
    playbackController?.abort();
    playbackController = null;
    bufferingSince = null;
    if (recordTimer !== undefined) clearTimeout(recordTimer);
    recordTimer = undefined;
    if (get()._seekTimeout) clearTimeout(get()._seekTimeout);
    set({
      playbackTarget: null,
      playbackGeneration: get().playbackGeneration + 1,
      playbackDetail: null,
      playbackSources: [],
      playbackSamples: {},
      playbackScope: "",
      playbackError: null,
      lastLoadedStatus: null,
      videoRef: null,
      _seekTimeout: undefined,
      _isRecordSaveThrottled: false,
      isSeeking: false,
      seekPosition: 0,
      seekDeltaMillis: 0,
      progressPosition: 0,
      episodes: [],
      currentEpisodeIndex: 0,
      status: null,
      isLoading: true,
      showControls: false,
      showEpisodeModal: false,
      showSourceModal: false,
      showSpeedModal: false,
      showNextEpisodeOverlay: false,
      initialPosition: 0,
      playbackRate: 1.0,
      introEndTime: undefined,
      outroStartTime: undefined,
    });
  },

  handleVideoError: async (errorType: "ssl" | "network" | "other", failedUrl: string) => {
    const perfStart = performance.now();
    logger.error(`[VIDEO_ERROR] Handling ${errorType} error for current media`);

    const { playbackDetail: detail, currentEpisodeIndex, playbackGeneration, playbackScope } = get();
    if (playbackScope !== scopeKey()) return;

    if (!detail) {
      logger.error(`[VIDEO_ERROR] Cannot fallback - no detail available`);
      set({ isLoading: false });
      return;
    }

    const episode = get().episodes[currentEpisodeIndex];
    if (!episode || episode.url !== failedUrl) return;
    // One proxy fallback for this exact direct route, not another speed sample.
    if (episode.fallbackUrl && episode.fallbackUrl !== failedUrl) {
      const next = [...get().episodes];
      next[currentEpisodeIndex] = { ...episode, url: episode.fallbackUrl, fallbackUrl: undefined };
      const status = get().lastLoadedStatus;
      bufferingSince = null;
      set({
        playbackGeneration: playbackGeneration + 1,
        episodes: next,
        status: null,
        initialPosition: status?.positionMillis ?? get().initialPosition,
        isLoading: true,
      });
      Toast.show({ type: "info", text1: "直连缓冲受阻，已切至代理中转加速" });
      return;
    }
    if (api.isLibreTV) {
      // Cross-source episode alignment is not authoritative. Explicit manual selection only.
      get().failPlayback(playbackGeneration, "当前片源播放失败，请切换其他可用线路");
      return;
    }

    const currentSource = detail.source;
    const errorReason = `${errorType} error`;
    useDetailStore.getState().markSourceAsFailed(currentSource, errorReason);

    const fallbackSource = useDetailStore.getState().getNextAvailableSource(currentSource, currentEpisodeIndex);

    if (!fallbackSource) {
      Toast.show({
        type: "error",
        text1: "播放失败",
        text2: "所有播放源都不可用，请稍后重试",
      });
      set({ isLoading: false });
      return;
    }

    try {
      await useDetailStore.getState().setDetail(fallbackSource);
      if (get().playbackGeneration !== playbackGeneration || scopeKey() !== playbackScope) return;

      const newEpisodes = fallbackSource.episodes || [];
      if (newEpisodes.length > currentEpisodeIndex) {
        const mappedEpisodes = newEpisodes.map((ep, index) => ({
          url: directEpisode(fallbackSource, index) || ep,
          fallbackUrl: directEpisode(fallbackSource, index) ? ep : undefined,
          title: `第 ${index + 1} 集`,
        }));

        set({
          playbackDetail: snapshot(fallbackSource),
          episodes: mappedEpisodes,
          isLoading: false,
        });

        const perfEnd = performance.now();
        logger.info(`[VIDEO_ERROR] Successfully switched to fallback source in ${(perfEnd - perfStart).toFixed(2)}ms`);

        Toast.show({
          type: "success",
          text1: "已切换播放源",
          text2: `正在使用 ${fallbackSource.source_name}`,
        });
      } else {
        set({ isLoading: false });
      }
    } catch (error) {
      logger.error(`[VIDEO_ERROR] Failed to switch to fallback source:`, error);
      set({ isLoading: false });
    }
  },
}));

export default usePlayerStore;

export const selectCurrentEpisode = (state: PlayerState) => {
  if (
    state.episodes &&
    Array.isArray(state.episodes) &&
    state.episodes.length > 0 &&
    state.currentEpisodeIndex >= 0 &&
    state.currentEpisodeIndex < state.episodes.length
  ) {
    const episode = state.episodes[state.currentEpisodeIndex];
    if (episode && episode.url && episode.url.trim() !== "") {
      return episode;
    }
  }
  return undefined;
};

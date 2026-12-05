import { create } from "zustand";
import { SettingsManager, LoginCredentialsManager, LegacySessionManager } from "@/services/storage";
import { api, ServerConfig } from "@/services/api";
import { storageConfig } from "@/services/storageConfig";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("SettingsStore");

// 模块级引用：当前正在进行的 fetchServerConfig Promise。
// 供 authStore.checkLoginStatus 直接 await，避免用固定超时轮询导致冷启动误判。
let serverConfigPromise: Promise<void> | null = null;
let configBase = "";
let configGeneration = 0;

/**
 * 获取当前正在进行的 fetchServerConfig Promise（若没有则返回 null）。
 * 调用方可 await 它以确保 serverConfig 已就绪，而不是用固定超时轮询。
 */
export function getServerConfigPromise(): Promise<void> | null {
  return serverConfigPromise;
}

interface SettingsState {
  apiBaseUrl: string; // committed server address only
  draftApiBaseUrl: string;
  m3uUrl: string;
  remoteInputEnabled: boolean;
  videoSource: {
    enabledAll: boolean;
    sources: {
      [key: string]: boolean;
    };
  };
  isModalVisible: boolean;
  serverConfig: ServerConfig | null;
  serverConfigError: string | null;
  isLoadingServerConfig: boolean;
  loadSettings: () => Promise<void>;
  fetchServerConfig: () => Promise<void>;
  setApiBaseUrl: (url: string) => void;
  setM3uUrl: (url: string) => void;
  setRemoteInputEnabled: (enabled: boolean) => void;
  saveSettings: () => Promise<void>;
  setVideoSource: (config: { enabledAll: boolean; sources: { [key: string]: boolean } }) => void;
  showModal: () => void;
  hideModal: () => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  apiBaseUrl: "",
  draftApiBaseUrl: "",
  m3uUrl: "",
  remoteInputEnabled: false,
  isModalVisible: false,
  serverConfig: null,
  serverConfigError: null,
  isLoadingServerConfig: false,
  videoSource: {
    enabledAll: true,
    sources: {},
  },
  loadSettings: async () => {
    const settings = await SettingsManager.get();
    const base = settings.apiBaseUrl || "";
    const changed = api.baseURL !== base || get().apiBaseUrl !== base;
    if (changed) {
      configGeneration++;
      serverConfigPromise = null;
      configBase = "";
      api.setBaseUrl(base);
      storageConfig.setScope(api.isLibreTV ? base + ":anonymous" : "");
      storageConfig.setStorageType(undefined);
    }
    set({
      apiBaseUrl: base,
      draftApiBaseUrl: base,
      m3uUrl: settings.m3uUrl,
      remoteInputEnabled: settings.remoteInputEnabled || false,
      videoSource: settings.videoSource || { enabledAll: true, sources: {} },
      ...(changed
        ? {
            serverConfig: null,
            serverConfigError: null,
            isLoadingServerConfig: Boolean(base),
          }
        : {}),
    });
    if (base && !get().serverConfig) await get().fetchServerConfig();
  },
  fetchServerConfig: () => {
    const base = api.baseURL;
    if (!base || base !== get().apiBaseUrl) return Promise.resolve();
    if (serverConfigPromise && configBase === base) return serverConfigPromise;
    const generation = ++configGeneration;
    configBase = base;
    const current = () => configGeneration === generation && api.baseURL === base && get().apiBaseUrl === base;
    const p = (async () => {
      set({ isLoadingServerConfig: true, serverConfigError: null });
      try {
        const config = await api.getServerConfig();
        if (config && current()) {
          storageConfig.setStorageType(config.StorageType);
          set({ serverConfig: config, serverConfigError: null });
        }
      } catch (error) {
        if (current()) {
          set({
            serverConfig: null,
            serverConfigError: error instanceof Error ? error.message : "服务器连接失败",
          });
        }
        logger.error("Failed to fetch server config:", error);
      } finally {
        if (current()) {
          serverConfigPromise = null;
          set({ isLoadingServerConfig: false });
        }
      }
    })();
    serverConfigPromise = p;
    return p;
  },
  setApiBaseUrl: (url) => set({ draftApiBaseUrl: url }),
  setM3uUrl: (url) => set({ m3uUrl: url }),
  setRemoteInputEnabled: (enabled) => set({ remoteInputEnabled: enabled }),
  setVideoSource: (config) => set({ videoSource: config }),
  saveSettings: async () => {
    const { draftApiBaseUrl, m3uUrl, remoteInputEnabled, videoSource } = get();
    const currentSettings = await SettingsManager.get();
    const currentApiBaseUrl = currentSettings.apiBaseUrl;
    let processedApiBaseUrl = draftApiBaseUrl.trim();
    if (processedApiBaseUrl.endsWith("/")) {
      processedApiBaseUrl = processedApiBaseUrl.slice(0, -1);
    }

    if (processedApiBaseUrl && !/^https?:\/\//i.test(processedApiBaseUrl)) {
      const hostPart = processedApiBaseUrl.split("/")[0];
      const isIpAddress = /^((\d{1,3}\.){3}\d{1,3})(:\d+)?$/.test(hostPart);
      const hasPort = /:\d+/.test(hostPart);

      if (isIpAddress || hasPort) {
        processedApiBaseUrl = "http://" + processedApiBaseUrl;
      } else {
        processedApiBaseUrl = "https://" + processedApiBaseUrl;
      }
    }

    if (processedApiBaseUrl) {
      const parsed = new URL(processedApiBaseUrl);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash)
        throw new Error("服务器地址无效");
      if (parsed.pathname.replace(/\/$/, "") === "/orion" && parsed.protocol !== "https:")
        throw new Error("LibreTV 需要 HTTPS 地址");
    }
    await SettingsManager.save({
      apiBaseUrl: processedApiBaseUrl,
      m3uUrl,
      remoteInputEnabled,
      videoSource,
    });
    const changed = api.baseURL !== processedApiBaseUrl || currentApiBaseUrl !== processedApiBaseUrl;
    if (changed) {
      await LegacySessionManager?.clear?.();
      await AsyncStorage.removeItem?.("authCookies");
      await LoginCredentialsManager.clear();
      configGeneration++;
      serverConfigPromise = null;
      configBase = "";
      api.setBaseUrl(processedApiBaseUrl);
      storageConfig.setScope(api.isLibreTV ? processedApiBaseUrl + ":anonymous" : "");
      storageConfig.setStorageType(undefined);
    }
    set({
      isModalVisible: false,
      apiBaseUrl: processedApiBaseUrl,
      draftApiBaseUrl: processedApiBaseUrl,
      ...(changed
        ? {
            serverConfig: null,
            serverConfigError: null,
            isLoadingServerConfig: Boolean(processedApiBaseUrl),
          }
        : {}),
    });
    if (processedApiBaseUrl && (changed || !get().serverConfig)) await get().fetchServerConfig();
  },
  showModal: () => set({ isModalVisible: true }),
  hideModal: () => set({ isModalVisible: false }),
}));

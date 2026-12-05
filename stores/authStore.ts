import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "@/services/api";
import { storageConfig } from "@/services/storageConfig";
import { LoginCredentialsManager, LegacySessionManager } from "@/services/storage";
import { useSettingsStore, getServerConfigPromise } from "./settingsStore";
import Toast from "react-native-toast-message";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("AuthStore");

interface AuthState {
  isLoggedIn: boolean;
  isLoginModalVisible: boolean;
  loginLibreTV: (password: string, onSession: () => void) => Promise<void>;
  showLoginModal: () => void;
  hideLoginModal: () => void;
  checkLoginStatus: (apiBaseUrl?: string) => Promise<void>;
  // 用已保存的用户名/密码自动重连会话；失败才弹登录框。
  restoreSession: () => Promise<void>;
  logout: () => Promise<void>;
}

// 并发去重：多个请求同时 401 时只触发一次自动登录
let restorePromise: Promise<void> | null = null;
let authGeneration = 0;
let manualLogin = false;
let verifiedBase = "";
let observedBase = "";
let sessionCheck: { base: string; generation: number; promise: Promise<void> } | null = null;

async function hasLegacyAuthSession(baseURL: string): Promise<boolean> {
  if (typeof LegacySessionManager?.hasActiveSession === "function") {
    return LegacySessionManager.hasActiveSession(baseURL);
  }
  const raw = await AsyncStorage.getItem("authCookies");
  return Boolean(raw && raw.trim() !== "");
}

async function clearLegacyAuthSession(): Promise<void> {
  if (typeof LegacySessionManager?.clear === "function") {
    await LegacySessionManager.clear();
    return;
  }
  await AsyncStorage.removeItem?.("authCookies");
}

const useAuthStore = create<AuthState>((set, get) => ({
  isLoggedIn: false,
  isLoginModalVisible: false,
  showLoginModal: () => set({ isLoginModalVisible: true }),
  hideLoginModal: () => set({ isLoginModalVisible: false }),
  loginLibreTV: async (password, onSession) => {
    if (manualLogin) throw new Error("登录正在进行");
    const base = api.baseURL,
      generation = ++authGeneration;
    observedBase = base;
    manualLogin = true;
    verifiedBase = "";
    set({ isLoggedIn: false });
    const current = () => api.baseURL === base && authGeneration === generation;
    try {
      const result = await api.login(undefined, password);
      if (!current()) throw new Error("服务器已变更");
      if (!result.ok) throw new Error("服务器未确认登录");
      onSession();
      const session = await api.getSession().catch((error) => {
        if (error instanceof Error && error.message === "UNAUTHORIZED")
          throw new Error("密码验证成功，但服务器拒绝会话（HTTP 401）");
        throw error;
      });
      if (!current()) throw new Error("服务器已变更");
      if (!session.ok || !["admin", "viewer"].includes(session.role)) throw new Error("会话验证失败");
      storageConfig.setScope(base + ":" + session.role);
      verifiedBase = base;
      set({ isLoggedIn: true, isLoginModalVisible: false });
      if (api.getSessionDiagnostics().persistence === "failed")
        Toast.show({ type: "error", text1: "登录成功，但会话保存失败，重启后可能需要重新登录" });
    } catch (error) {
      if (current()) {
        storageConfig.setScope(base + ":anonymous");
        set({ isLoggedIn: false, isLoginModalVisible: true });
      }
      throw error;
    } finally {
      manualLogin = false;
      if (api.baseURL !== base) void get().checkLoginStatus(api.baseURL);
    }
  },
  checkLoginStatus: async (apiBaseUrl?: string) => {
    if ((apiBaseUrl || "") !== api.baseURL) return;
    if (observedBase !== api.baseURL) {
      observedBase = api.baseURL;
      authGeneration++;
      verifiedBase = "";
      set({ isLoggedIn: false, isLoginModalVisible: false });
    }
    if (manualLogin) return;
    const generation = authGeneration;
    if (api.isLibreTV && apiBaseUrl === verifiedBase && get().isLoggedIn) return;
    if (!apiBaseUrl) {
      set({ isLoggedIn: false, isLoginModalVisible: false });
      return;
    }
    try {
      let serverConfig = useSettingsStore.getState().serverConfig;
      const maxAttempts = 3;
      for (let attempt = 0; attempt < maxAttempts && !serverConfig?.StorageType; attempt++) {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        if (useSettingsStore.getState().isLoadingServerConfig) {
          const pending = getServerConfigPromise();
          if (pending) {
            await pending;
          }
        } else {
          await useSettingsStore.getState().fetchServerConfig();
        }
        serverConfig = useSettingsStore.getState().serverConfig;
      }

      if (manualLogin || generation !== authGeneration) return;
      if (!serverConfig?.StorageType) {
        Toast.show({ type: "error", text1: "请检查网络或者服务器地址是否可用" });
        return;
      }

      if (api.isLibreTV) {
        if (serverConfig.AuthRequired !== true || serverConfig.ApiVersion !== "libretv-orion-v1") {
          set({ isLoggedIn: false, isLoginModalVisible: false });
          Toast.show({ type: "error", text1: "LibreTV API 版本不兼容" });
          return;
        }
        if (manualLogin || generation !== authGeneration || api.baseURL !== apiBaseUrl) return;
        const base = apiBaseUrl;
        if (sessionCheck?.base === base && sessionCheck.generation === generation) return sessionCheck.promise;
        const current = () => !manualLogin && authGeneration === generation && api.baseURL === base;
        const promise = (async () => {
          try {
            const session = await api.getSession();
            if (!current()) return;
            if (!session.ok || !["admin", "viewer"].includes(session.role)) throw new Error("UNAUTHORIZED");
            storageConfig.setScope(base + ":" + session.role);
            verifiedBase = base;
            set({ isLoggedIn: true, isLoginModalVisible: false });
          } catch {
            if (!current()) return;
            verifiedBase = "";
            storageConfig.setScope(base + ":anonymous");
            set({ isLoggedIn: false, isLoginModalVisible: true });
          }
        })();
        sessionCheck = { base, generation, promise };
        try {
          await promise;
        } finally {
          if (sessionCheck?.promise === promise) sessionCheck = null;
        }
        return;
      }

      const sessionActive = await hasLegacyAuthSession(apiBaseUrl);
      if (!sessionActive) {
        if (serverConfig && serverConfig.StorageType === "localstorage") {
          const loginResult = await api.login().catch(() => {
            set({ isLoggedIn: false, isLoginModalVisible: true });
          });
          if (loginResult && loginResult.ok) {
            set({ isLoggedIn: true });
          }
        } else {
          await get().restoreSession();
        }
      } else {
        set({ isLoggedIn: true, isLoginModalVisible: false });
      }
    } catch (error) {
      logger.error("Failed to check login status:", error);
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        await get().restoreSession();
      } else {
        set({ isLoggedIn: false });
      }
    }
  },
  restoreSession: async () => {
    if (api.isLibreTV) {
      if (manualLogin) return;
      authGeneration++;
      verifiedBase = "";
      storageConfig.setScope(api.baseURL + ":anonymous");
      set({ isLoggedIn: false, isLoginModalVisible: true });
      return;
    }
    if (!restorePromise) {
      restorePromise = (async () => {
        const creds = await LoginCredentialsManager.get();
        if (!creds || !creds.username || !creds.password) {
          set({ isLoggedIn: false, isLoginModalVisible: true });
          return;
        }
        try {
          const result = await api.login(creds.username, creds.password);
          if (result && result.ok) {
            set({ isLoggedIn: true, isLoginModalVisible: false });
          } else {
            throw new Error("UNAUTHORIZED");
          }
        } catch (error) {
          logger.warn("restoreSession auto-login failed, showing login modal.", error);
          await clearLegacyAuthSession();
          set({ isLoggedIn: false, isLoginModalVisible: true });
        }
      })().finally(() => {
        restorePromise = null;
      });
    }
    return restorePromise;
  },
  logout: async () => {
    const base = api.baseURL,
      generation = ++authGeneration;
    verifiedBase = "";
    try {
      await api.logout();
    } catch (error) {
      logger.error("Failed to logout:", error);
    } finally {
      if (base === api.baseURL && generation === authGeneration) {
        if (api.isLibreTV) storageConfig.setScope(base + ":anonymous");
        set({ isLoggedIn: false, isLoginModalVisible: true });
      }
    }
  },
}));

api.setSessionRestorer(async () => {
  await useAuthStore.getState().restoreSession();
  return useAuthStore.getState().isLoggedIn;
});

export default useAuthStore;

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
let restoreContext: { base: string; generation: number; promise: Promise<void> } | null = null;
let authGeneration = 0;
let manualLogin = false;
let verifiedBase = "";
let observedBase = "";
let sessionCheck: { base: string; generation: number; promise: Promise<void> } | null = null;

async function hasLocalLegacyHint(baseURL: string): Promise<boolean> {
  if (typeof LegacySessionManager?.hasLocalSessionHint === "function") {
    return LegacySessionManager.hasLocalSessionHint(baseURL);
  }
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

async function clearSavedLoginCredentials(): Promise<void> {
  if (typeof LoginCredentialsManager?.clear === "function") {
    await LoginCredentialsManager.clear();
  }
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
      restoreContext = null;
      sessionCheck = null;
      set({ isLoggedIn: false, isLoginModalVisible: false });
    }
    if (manualLogin) return;
    const generation = authGeneration;
    if (apiBaseUrl && apiBaseUrl === verifiedBase && get().isLoggedIn) return;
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

      if (manualLogin || generation !== authGeneration || api.baseURL !== apiBaseUrl) return;
      if (!serverConfig?.StorageType) {
        Toast.show({ type: "error", text1: "请检查网络或者服务器地址是否可用" });
        return;
      }

      const base = apiBaseUrl;
      const current = () => !manualLogin && authGeneration === generation && api.baseURL === base;
      if (sessionCheck?.base === base && sessionCheck.generation === generation) {
        return sessionCheck.promise;
      }

      if (api.isLibreTV) {
        if (serverConfig.AuthRequired !== true || serverConfig.ApiVersion !== "libretv-orion-v1") {
          set({ isLoggedIn: false, isLoginModalVisible: false });
          Toast.show({ type: "error", text1: "LibreTV API 版本不兼容" });
          return;
        }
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

      // Non-LibreTV backend: NEVER treat local LegacySessionManager hint alone as proof of a live
      // server session. Always verify against the server to catch expired cookies or server restarts.
      const promise = (async () => {
        const localHint = await hasLocalLegacyHint(base);
        if (!current()) return;

        if (localHint || serverConfig!.StorageType === "localstorage") {
          const serverValid = await api.verifyLegacySession(serverConfig!.StorageType);
          if (!current()) return;
          if (serverValid) {
            if (!localHint && typeof LegacySessionManager?.markAuthenticated === "function") {
              await LegacySessionManager.markAuthenticated(base);
            }
            if (!current()) return;
            verifiedBase = base;
            set({ isLoggedIn: true, isLoginModalVisible: false });
            return;
          }
          // Server rejected cookie/session: clear stale local hint and attempt recovery.
          await clearLegacyAuthSession();
          if (!current()) return;
        }

        if (serverConfig!.StorageType === "localstorage") {
          const loginResult = await api.login().catch(() => null);
          if (!current()) return;
          if (loginResult && loginResult.ok) {
            verifiedBase = base;
            set({ isLoggedIn: true, isLoginModalVisible: false });
            return;
          }
        }

        await get().restoreSession();
      })();

      sessionCheck = { base, generation, promise };
      try {
        await promise;
      } finally {
        if (sessionCheck?.promise === promise) sessionCheck = null;
      }
    } catch (error) {
      if (manualLogin || generation !== authGeneration || api.baseURL !== apiBaseUrl) return;
      logger.error("Failed to check login status:", error);
      verifiedBase = "";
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

    const base = api.baseURL;
    if (!base || manualLogin) return;
    if (observedBase !== base) {
      observedBase = base;
      authGeneration++;
      verifiedBase = "";
    }
    const generation = authGeneration;
    const current = () => !manualLogin && api.baseURL === base && authGeneration === generation;

    if (restoreContext?.base === base && restoreContext.generation === generation) {
      return restoreContext.promise;
    }

    const promise = (async () => {
      const serverConfig = useSettingsStore.getState().serverConfig;
      const passwordOnly = serverConfig?.StorageType === "localstorage";
      const creds = await LoginCredentialsManager.get();
      if (!current()) return;

      if (!creds || !creds.password || (!passwordOnly && !creds.username)) {
        await clearLegacyAuthSession();
        if (!current()) return;
        verifiedBase = "";
        set({ isLoggedIn: false, isLoginModalVisible: true });
        return;
      }

      try {
        const result = await api.login(passwordOnly ? undefined : creds.username, creds.password);
        if (!current()) return;
        if (result && result.ok) {
          verifiedBase = base;
          set({ isLoggedIn: true, isLoginModalVisible: false });
        } else {
          throw new Error("UNAUTHORIZED");
        }
      } catch (error) {
        if (!current()) return;
        logger.warn("restoreSession auto-login failed, showing login modal.", error);
        verifiedBase = "";
        await clearLegacyAuthSession();
        if (!current()) return;
        set({ isLoggedIn: false, isLoginModalVisible: true });
      }
    })().finally(() => {
      if (restoreContext?.promise === promise) {
        restoreContext = null;
      }
    });

    restoreContext = { base, generation, promise };
    return promise;
  },
  logout: async () => {
    const base = api.baseURL,
      generation = ++authGeneration;
    verifiedBase = "";
    restoreContext = null;
    sessionCheck = null;
    try {
      await api.logout();
    } catch (error) {
      logger.error("Failed to logout:", error);
    } finally {
      await Promise.all([clearLegacyAuthSession(), clearSavedLoginCredentials()]);
      if (base === api.baseURL && generation === authGeneration) {
        if (api.isLibreTV) storageConfig.setScope(base + ":anonymous");
        set({ isLoggedIn: false, isLoginModalVisible: true });
      }
    }
  },
}));

api.setSessionRestorer(async () => {
  const baseBefore = api.baseURL;
  await useAuthStore.getState().restoreSession();
  return api.baseURL === baseBefore && useAuthStore.getState().isLoggedIn;
});

export default useAuthStore;

import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "@/services/api";
import { storageConfig } from "@/services/storageConfig";
import { LoginCredentialsManager } from "@/services/storage";
import { useSettingsStore, getServerConfigPromise } from "./settingsStore";
import Toast from "react-native-toast-message";
import Logger from "@/utils/Logger";

const logger = Logger.withTag('AuthStore');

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

const useAuthStore = create<AuthState>((set, get) => ({
  isLoggedIn: false,
  isLoginModalVisible: false,
  showLoginModal: () => set({ isLoginModalVisible: true }),
  hideLoginModal: () => set({ isLoginModalVisible: false }),
  loginLibreTV: async (password, onSession) => {
    if (manualLogin) throw new Error("登录正在进行");
    const base = api.baseURL, generation = ++authGeneration;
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
      const session = await api.getSession().catch(error => {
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
      // 确保拿到服务器配置。冷启动时第一次 getServerConfig 请求常因网络栈未就绪而失败，
      // 因此最多重试几次（每次间隔短暂等待），拿到 StorageType 才继续；全部失败才提示。
      // 直接 await 真实请求（不用固定超时轮询），既处理"慢"也处理"第一次失败"。
      let serverConfig = useSettingsStore.getState().serverConfig;
      const maxAttempts = 3;
      for (let attempt = 0; attempt < maxAttempts && !serverConfig?.StorageType; attempt++) {
        if (attempt > 0) {
          // 重试前短暂等待，给冷启动的网络/服务器一点时间就绪
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        if (useSettingsStore.getState().isLoadingServerConfig) {
          // 已在加载：直接 await 正在进行的请求 Promise，等它真正完成
          const pending = getServerConfigPromise();
          if (pending) {
            await pending;
          }
        } else {
          // 尚未开始拉取（或上次失败）：主动拉取并等待结果
          await useSettingsStore.getState().fetchServerConfig();
        }
        serverConfig = useSettingsStore.getState().serverConfig;
      }

      if (manualLogin || generation !== authGeneration) return;
      if (!serverConfig?.StorageType) {
        // 到这里说明配置确实拉取失败（网络不通/地址错误/接口异常）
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
          } catch (error) {
            if (!current()) return;
            verifiedBase = "";
            storageConfig.setScope(base + ":anonymous");
            // Keep an existing prompt visible on transient errors.
            set({ isLoggedIn: false, isLoginModalVisible: true });
          }
        })();
        sessionCheck = { base, generation, promise };
        try { await promise; } finally { if (sessionCheck?.promise === promise) sessionCheck = null; }
        return;
      }
      const authToken = await AsyncStorage.getItem('authCookies');
      if (!authToken || authToken.trim() === '') {
        if (serverConfig && serverConfig.StorageType === "localstorage") {
          const loginResult = await api.login().catch(() => {
            set({ isLoggedIn: false, isLoginModalVisible: true });
          });
          if (loginResult && loginResult.ok) {
            set({ isLoggedIn: true });
          }
        } else {
          // 非 localstorage：需要账号密码。优先用已保存凭据自动重新登录，
          // 会话超时(401)时也能静默续期，只有重登失败才弹登录框。
          await get().restoreSession();
        }
      } else {
        set({ isLoggedIn: true, isLoginModalVisible: false });
      }
    } catch (error) {
      logger.error("Failed to check login status:", error);
      if (error instanceof Error && error.message === "UNAUTHORIZED") {
        // 会话已过期：用保存的凭据尝试自动重连，失败再弹登录框。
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
    // 并发去重：多个 401 同时触发时只执行一次自动登录
    if (!restorePromise) {
      restorePromise = (async () => {
        const creds = await LoginCredentialsManager.get();
        if (!creds || !creds.username) {
          // 无可用凭据，需要用户手动登录。
          set({ isLoggedIn: false, isLoginModalVisible: true });
          return;
        }
        try {
          // 用保存的用户名/密码自动登录，服务器会在成功时刷新 authCookies。
          const result = await api.login(creds.username, creds.password);
          if (result && result.ok) {
            set({ isLoggedIn: true, isLoginModalVisible: false });
          } else {
            throw new Error("UNAUTHORIZED");
          }
        } catch (error) {
          // 自动登录失败，仍需用户手动输入。
          logger.warn("restoreSession auto-login failed, showing login modal.", error);
          await AsyncStorage.removeItem("authCookies");
          set({ isLoggedIn: false, isLoginModalVisible: true });
        }
      })().finally(() => {
        restorePromise = null;
      });
    }
    return restorePromise;
  },
  logout: async () => {
    const base = api.baseURL, generation = ++authGeneration;
    verifiedBase = "";
    try { await api.logout(); }
    catch (error) { logger.error("Failed to logout:", error); }
    finally {
      if (base === api.baseURL && generation === authGeneration) {
        if (api.isLibreTV) storageConfig.setScope(base + ":anonymous");
        set({ isLoggedIn: false, isLoginModalVisible: true });
      }
    }
  },
}));

// 注册会话恢复回调：API 层遇到 401 时自动重登并重试
api.setSessionRestorer(async () => {
  await useAuthStore.getState().restoreSession();
  return useAuthStore.getState().isLoggedIn;
});

export default useAuthStore;

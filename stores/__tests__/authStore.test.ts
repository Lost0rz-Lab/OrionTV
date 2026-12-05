import Toast from "react-native-toast-message";
import { api } from "../../services/api";
import { LegacySessionManager, LoginCredentialsManager } from "../../services/storage";
import { storageConfig } from "../../services/storageConfig";
import useAuthStore from "../authStore";
import { useSettingsStore } from "../settingsStore";

let mockWriteRev = 0;

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: { setItem: jest.fn(async () => {}), getItem: jest.fn(async () => null), removeItem: jest.fn(async () => {}) },
}));
jest.mock("../../services/storage", () => ({
  LoginCredentialsManager: {
    get: jest.fn(async () => null),
    clear: jest.fn(async () => {}),
    clearWithStatus: jest.fn(async () => {
      mockWriteRev++;
      return { status: "ok", credentials: null };
    }),
    saveWithStatus: jest.fn(async () => {
      mockWriteRev++;
      return { status: "ok", credentials: null };
    }),
    getWriteRevision: jest.fn(() => mockWriteRev),
  },
  LegacySessionManager: {
    hasLocalSessionHint: jest.fn(async () => true),
    clear: jest.fn(async () => "ok"),
    markAuthenticated: jest.fn(async () => "ok"),
  },
}));
jest.mock("react-native-toast-message", () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

describe("authStore session lifecycle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("verifies cold-start session, handles expired cookies, server switch, logout, and late responses", async () => {
    const libreA = "https://first.example.org/orion";
    const libreB = "https://second.example.org/orion";
    api.setBaseUrl(libreA);
    const scopeBefore = api.sessionScopeKey;
    useSettingsStore.setState({
      apiBaseUrl: libreA,
      serverConfig: {
        SiteName: "First",
        StorageType: "localstorage",
        AuthRequired: true,
        ApiVersion: "libretv-orion-v1",
      },
      isLoadingServerConfig: false,
    } as any);

    // Cold-start expired session on server -> opens modal and sets anonymous scope
    let releaseFirstCheck!: (v: any) => void;
    const sessionSpy = jest
      .spyOn(api, "getSession")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseFirstCheck = resolve;
          })
      );

    const inflightCheckOnA = useAuthStore.getState().checkLoginStatus(libreA);
    // Switch server while old check is in flight -> old server completion is ignored
    api.setBaseUrl(libreB);
    expect(api.sessionScopeKey).not.toBe(scopeBefore);
    releaseFirstCheck({ ok: true, role: "viewer" });
    await inflightCheckOnA;
    expect(useAuthStore.getState().isLoggedIn).toBe(false);

    // Cold-start check on libreB with expired cookie (401) -> prompts login
    useSettingsStore.setState({
      apiBaseUrl: libreB,
      serverConfig: {
        SiteName: "Second",
        StorageType: "localstorage",
        AuthRequired: true,
        ApiVersion: "libretv-orion-v1",
      },
      isLoadingServerConfig: false,
    } as any);
    sessionSpy.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    await useAuthStore.getState().checkLoginStatus(libreB);
    expect(storageConfig.scope).toBe(libreB + ":anonymous");
    expect(useAuthStore.getState().isLoggedIn).toBe(false);
    expect(useAuthStore.getState().isLoginModalVisible).toBe(true);

    // Legacy backend with local hint returning true still probes server and clears hint on rejection
    const legacyUrl = "https://legacy.example.org";
    api.setBaseUrl(legacyUrl);
    useSettingsStore.setState({
      apiBaseUrl: legacyUrl,
      serverConfig: { SiteName: "Legacy", StorageType: "redis" },
      isLoadingServerConfig: false,
    } as any);
    jest.spyOn(api, "verifyLegacySession").mockResolvedValueOnce(false);
    await useAuthStore.getState().checkLoginStatus(legacyUrl);
    expect(LegacySessionManager.clear).toHaveBeenCalled();
    expect(useAuthStore.getState().isLoggedIn).toBe(false);
    expect(useAuthStore.getState().isLoginModalVisible).toBe(true);

    // Explicit logout clears both LegacySessionManager and LoginCredentialsManager via clearWithStatus
    (LegacySessionManager.clear as jest.Mock).mockClear();
    const logoutSpy = jest.spyOn(api, "logout").mockResolvedValueOnce({ ok: true });
    await useAuthStore.getState().logout();
    expect(LoginCredentialsManager.clearWithStatus).toHaveBeenCalledTimes(1);
    expect(LegacySessionManager.clear).toHaveBeenCalledWith(legacyUrl);
    expect(useAuthStore.getState().isLoggedIn).toBe(false);
    expect(useAuthStore.getState().credentialCleanupError).toBeNull();

    // Server switch during in-flight logout does not clear new server session or credentials
    (LoginCredentialsManager.clearWithStatus as jest.Mock).mockClear();
    (LegacySessionManager.clear as jest.Mock).mockClear();
    api.setBaseUrl(legacyUrl);
    useSettingsStore.setState({
      apiBaseUrl: legacyUrl,
      serverConfig: { SiteName: "Legacy", StorageType: "redis" },
      isLoadingServerConfig: false,
    } as any);
    useAuthStore.setState({ isLoggedIn: true, isLoginModalVisible: false, credentialCleanupError: null });

    let releaseSwitchLogout!: (v: { ok: boolean }) => void;
    logoutSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseSwitchLogout = resolve;
        })
    );
    const pendingSwitchLogout = useAuthStore.getState().logout();

    api.setBaseUrl(libreA);
    useSettingsStore.setState({
      apiBaseUrl: libreA,
      serverConfig: {
        SiteName: "First",
        StorageType: "localstorage",
        AuthRequired: true,
        ApiVersion: "libretv-orion-v1",
      },
      isLoadingServerConfig: false,
    } as any);
    sessionSpy.mockResolvedValueOnce({ ok: true, role: "viewer" });
    await useAuthStore.getState().checkLoginStatus(libreA);
    expect(useAuthStore.getState().isLoggedIn).toBe(true);
    expect(storageConfig.scope).toBe(libreA + ":viewer");

    releaseSwitchLogout({ ok: true });
    await pendingSwitchLogout;
    expect(LoginCredentialsManager.clearWithStatus).not.toHaveBeenCalled();
    expect(LegacySessionManager.clear).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isLoggedIn).toBe(true);
    expect(useAuthStore.getState().isLoginModalVisible).toBe(false);
    expect(storageConfig.scope).toBe(libreA + ":viewer");

    // Same-server re-login during in-flight logout preserves newly saved credentials and session
    api.setBaseUrl(legacyUrl);
    useSettingsStore.setState({
      apiBaseUrl: legacyUrl,
      serverConfig: { SiteName: "Legacy", StorageType: "redis" },
      isLoadingServerConfig: false,
    } as any);
    useAuthStore.setState({ isLoggedIn: true, isLoginModalVisible: false, credentialCleanupError: null });

    let releaseReloginLogout!: (v: { ok: boolean }) => void;
    logoutSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseReloginLogout = resolve;
        })
    );
    const pendingReloginLogout = useAuthStore.getState().logout();

    jest.spyOn(api, "verifyLegacySession").mockResolvedValueOnce(true);
    await useAuthStore.getState().checkLoginStatus(legacyUrl);
    await LoginCredentialsManager.saveWithStatus({} as any);
    expect(useAuthStore.getState().isLoggedIn).toBe(true);

    releaseReloginLogout({ ok: true });
    await pendingReloginLogout;
    expect(LoginCredentialsManager.clearWithStatus).not.toHaveBeenCalled();
    expect(LegacySessionManager.clear).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isLoggedIn).toBe(true);
    expect(useAuthStore.getState().isLoginModalVisible).toBe(false);

    // Keychain delete_failed during logout is surfaced via error Toast and credentialCleanupError
    logoutSpy.mockResolvedValueOnce({ ok: true });
    (LoginCredentialsManager.clearWithStatus as jest.Mock).mockResolvedValueOnce({
      status: "delete_failed",
      credentials: null,
      error: "KEYCHAIN_DELETE_RETURNED_FALSE",
    });
    await useAuthStore.getState().logout();
    expect(LoginCredentialsManager.clearWithStatus).toHaveBeenCalledTimes(1);
    expect(Toast.show).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        text1: expect.stringContaining("删除失败"),
      })
    );
    expect(useAuthStore.getState().isLoggedIn).toBe(false);
    expect(useAuthStore.getState().isLoginModalVisible).toBe(true);
    expect(useAuthStore.getState().credentialCleanupError).toBe("KEYCHAIN_DELETE_RETURNED_FALSE");
  });
});

import { api } from "../../services/api";
import { LegacySessionManager, LoginCredentialsManager } from "../../services/storage";
import { storageConfig } from "../../services/storageConfig";
import useAuthStore from "../authStore";
import { useSettingsStore } from "../settingsStore";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: { setItem: jest.fn(async () => {}), getItem: jest.fn(async () => null), removeItem: jest.fn(async () => {}) },
}));
jest.mock("../../services/storage", () => ({
  LoginCredentialsManager: { get: jest.fn(async () => null), clear: jest.fn(async () => {}) },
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

    // Explicit logout clears both LegacySessionManager and LoginCredentialsManager
    jest.spyOn(api, "logout").mockResolvedValueOnce({ ok: true });
    await useAuthStore.getState().logout();
    expect(LoginCredentialsManager.clear).toHaveBeenCalled();
    expect(LegacySessionManager.clear).toHaveBeenCalled();
    expect(useAuthStore.getState().isLoggedIn).toBe(false);
  });
});

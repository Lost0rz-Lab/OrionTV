import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  LegacySessionManager,
  LoginCredentialsManager,
  setKeychainBridgeForTesting,
} from "../storage";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("react-native-toast-message", () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

const disk = new Map<string, string>();

describe("LoginCredentialsManager", () => {
  beforeEach(async () => {
    disk.clear();
    jest.clearAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (k: string) => disk.get(k) ?? null);
    (AsyncStorage.setItem as jest.Mock).mockImplementation(async (k: string, v: string) => {
      disk.set(k, v);
    });
    (AsyncStorage.removeItem as jest.Mock).mockImplementation(async (k: string) => {
      disk.delete(k);
    });
    setKeychainBridgeForTesting(null);
    await LoginCredentialsManager.clear();
    await LegacySessionManager.clear();
  });

  afterEach(() => {
    setKeychainBridgeForTesting(undefined);
    jest.restoreAllMocks();
  });

  test("distinguishes unsupported, read_failed, write_failed, delete_failed, and migrated without deleting legacy record on failure", async () => {
    const legacyKey = "mytv_login_credentials";
    const legacyPayload = '{"username":"miles","password":"p1"}';
    disk.set(legacyKey, legacyPayload);

    setKeychainBridgeForTesting(null);
    const unsupportedRes = await LoginCredentialsManager.getWithStatus();
    expect(unsupportedRes.status).toBe("unsupported");
    expect(disk.has(legacyKey)).toBe(true);

    await LoginCredentialsManager.clear();
    disk.set(legacyKey, legacyPayload);
    const store = new Map<string, string>();
    setKeychainBridgeForTesting({
      readSecureItem: async () => {
        throw new Error("READ_ERR");
      },
      writeSecureItem: async () => true,
      deleteSecureItem: async () => true,
    });
    expect((await LoginCredentialsManager.getWithStatus()).status).toBe("read_failed");
    expect(disk.has(legacyKey)).toBe(true);

    setKeychainBridgeForTesting({
      readSecureItem: async (k: string) => store.get(k) ?? null,
      writeSecureItem: async () => false,
      deleteSecureItem: async () => true,
    });
    expect((await LoginCredentialsManager.getWithStatus()).status).toBe("write_failed");
    expect(disk.get(legacyKey)).toBe(legacyPayload);
    expect(store.size).toBe(0);

    setKeychainBridgeForTesting({
      readSecureItem: async (k: string) => store.get(k) ?? null,
      writeSecureItem: async (k: string, v: string) => {
        store.set(k, v);
        return true;
      },
      deleteSecureItem: async () => false,
    });
    (AsyncStorage.removeItem as jest.Mock).mockRejectedValueOnce(new Error("DEL_ERR"));
    expect((await LoginCredentialsManager.getWithStatus()).status).toBe("delete_failed");
    expect((await LoginCredentialsManager.clearWithStatus()).status).toBe("delete_failed");

    store.clear();
    disk.set(legacyKey, legacyPayload);
    setKeychainBridgeForTesting({
      readSecureItem: async (k: string) => store.get(k) ?? null,
      writeSecureItem: async (k: string, v: string) => {
        store.set(k, v);
        return true;
      },
      deleteSecureItem: async (k: string) => {
        store.delete(k);
        return true;
      },
    });
    const migrated = await LoginCredentialsManager.getWithStatus();
    expect(migrated.status).toBe("migrated");
    expect(disk.has(legacyKey)).toBe(false);
  });

  test("prioritizes newly logged-in runtime credentials over legacy record and failed secure writes", async () => {
    const { api } = require("../api") as typeof import("../api");
    const useAuthStore = require("../../stores/authStore").default as typeof import("../../stores/authStore").default;
    const { useSettingsStore } = require("../../stores/settingsStore") as typeof import("../../stores/settingsStore");

    const legacyKey = "mytv_login_credentials";
    const legacyPayload = '{"username":"miles","password":"p1"}';
    const freshUnsupported = JSON.parse('{"username":"miles","password":"p2"}');
    const freshWriteFailed = JSON.parse('{"username":"miles","password":"p3"}');

    disk.set(legacyKey, legacyPayload);
    setKeychainBridgeForTesting(null);

    const savedUnsupported = await LoginCredentialsManager.saveWithStatus(freshUnsupported);
    expect(savedUnsupported).toEqual({
      status: "unsupported",
      credentials: freshUnsupported,
    });
    expect(disk.get(legacyKey)).toBe(legacyPayload);
    expect(Array.from(disk.values()).some((v) => v.includes('"p2"'))).toBe(false);

    expect(await LoginCredentialsManager.getWithStatus()).toEqual({
      status: "unsupported",
      credentials: freshUnsupported,
    });
    expect(await LoginCredentialsManager.get()).toEqual(freshUnsupported);

    const mockServer = "mock-priority-server";
    api.setBaseUrl(mockServer);
    useSettingsStore.setState({
      apiBaseUrl: mockServer,
      serverConfig: { SiteName: "Priority", StorageType: "redis" },
      isLoadingServerConfig: false,
    } as any);
    useAuthStore.setState({ isLoggedIn: false, isLoginModalVisible: false });

    const loginSpy = jest
      .spyOn(api, "login")
      .mockImplementation(async (u?: string, p?: string) => ({
        ok: u === "miles" && p === "p2",
      }));

    await useAuthStore.getState().restoreSession();
    expect(loginSpy).toHaveBeenCalledWith("miles", "p2");
    expect(useAuthStore.getState().isLoggedIn).toBe(true);

    const store = new Map<string, string>([
      ["orion_sec_login_credentials", '{"username":"miles","password":"p0"}'],
    ]);
    let canWrite = false;
    setKeychainBridgeForTesting({
      readSecureItem: async (k: string) => store.get(k) ?? null,
      writeSecureItem: async (k: string, v: string) => {
        if (!canWrite) return false;
        store.set(k, v);
        return true;
      },
      deleteSecureItem: async (k: string) => {
        store.delete(k);
        return true;
      },
    });

    const savedWriteFail = await LoginCredentialsManager.saveWithStatus(freshWriteFailed);
    expect(savedWriteFail.status).toBe("write_failed");
    expect(savedWriteFail.credentials).toEqual(freshWriteFailed);
    expect(disk.get(legacyKey)).toBe(legacyPayload);
    expect(Array.from(disk.values()).some((v) => v.includes('"p3"'))).toBe(false);

    const readWriteFail = await LoginCredentialsManager.getWithStatus();
    expect(readWriteFail.status).toBe("write_failed");
    expect(readWriteFail.credentials).toEqual(freshWriteFailed);

    useAuthStore.setState({ isLoggedIn: false, isLoginModalVisible: false });
    loginSpy.mockClear();
    loginSpy.mockImplementation(async (u?: string, p?: string) => ({
      ok: u === "miles" && p === "p3",
    }));
    await useAuthStore.getState().restoreSession();
    expect(loginSpy).toHaveBeenCalledWith("miles", "p3");
    expect(useAuthStore.getState().isLoggedIn).toBe(true);

    canWrite = true;
    const healed = await LoginCredentialsManager.getWithStatus();
    expect(healed).toEqual({
      status: "ok",
      credentials: freshWriteFailed,
    });
    expect(disk.has(legacyKey)).toBe(false);
    expect(JSON.parse(store.get("orion_sec_login_credentials")!)).toEqual(freshWriteFailed);
  });
});

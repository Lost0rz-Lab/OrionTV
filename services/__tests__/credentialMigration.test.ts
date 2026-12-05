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
});

import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules, Platform } from "react-native";
import { api, PlayRecord as ApiPlayRecord, Favorite as ApiFavorite } from "./api";
import { storageConfig } from "./storageConfig";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("Storage");

// --- Storage Keys ---
const STORAGE_KEYS = {
  SETTINGS: "mytv_settings",
  PLAYER_SETTINGS: "mytv_player_settings",
  FAVORITES: "mytv_favorites",
  PLAY_RECORDS: "mytv_play_records",
  SEARCH_HISTORY: "mytv_search_history",
  LEGACY_LOGIN_CREDENTIALS: "mytv_login_credentials",
  LOGIN_USERNAME_HINT: "mytv_login_username_hint",
  SECURE_LOGIN_CREDENTIALS: "orion_sec_login_credentials",
  SECURE_LEGACY_SESSION: "orion_sec_legacy_session",
  LEGACY_AUTH_COOKIE_KEY: "authCookies",
  LEGACY_SESSION_STATE: "mytv_legacy_session_state",
} as const;

export type PlayRecord = ApiPlayRecord & {
  introEndTime?: number;
  outroStartTime?: number;
};
export type Favorite = ApiFavorite;

export interface PlayerSettings {
  introEndTime?: number;
  outroStartTime?: number;
  playbackRate?: number;
}

export interface AppSettings {
  apiBaseUrl: string;
  remoteInputEnabled: boolean;
  videoSource: {
    enabledAll: boolean;
    sources: {
      [key: string]: boolean;
    };
  };
  m3uUrl: string;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export type CredentialStorageStatus =
  | "ok"
  | "migrated"
  | "unsupported"
  | "read_failed"
  | "write_failed"
  | "delete_failed";

export interface CredentialOperationResult {
  status: CredentialStorageStatus;
  credentials?: LoginCredentials | null;
  error?: string;
}

export type SecureStorageBackend = "keychain" | "web_session" | "unsupported";

type SecureKeychainBridge = {
  readSecureItem?: (key: string) => Promise<string | null>;
  writeSecureItem?: (key: string, value: string) => Promise<boolean>;
  deleteSecureItem?: (key: string) => Promise<boolean>;
};

let testKeychainBridgeOverride: SecureKeychainBridge | null | undefined = undefined;

export function setKeychainBridgeForTesting(
  bridge: SecureKeychainBridge | null | undefined
): void {
  testKeychainBridgeOverride = bridge;
}

function getNativeKeychainBridge(): SecureKeychainBridge | undefined {
  const bridge =
    testKeychainBridgeOverride !== undefined
      ? testKeychainBridgeOverride ?? undefined
      : (NativeModules?.OrionSessionCookies as SecureKeychainBridge | undefined);
  if (
    bridge &&
    typeof bridge.readSecureItem === "function" &&
    typeof bridge.writeSecureItem === "function" &&
    typeof bridge.deleteSecureItem === "function"
  ) {
    return bridge;
  }
  return undefined;
}

function getWebSessionStorage(): Storage | undefined {
  if (Platform.OS !== "web") return undefined;
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function detectSecureBackend(): SecureStorageBackend {
  if (getNativeKeychainBridge()) return "keychain";
  if (getWebSessionStorage()) return "web_session";
  return "unsupported";
}

// --- Helper ---
const generateKey = (source: string, id: string) => `${source}+${id}`;
// Serialize read-modify-write per captured storage key; failures never poison the queue.
const writeQueues = new Map<string, Promise<unknown>>();
function serialWrite<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(fn);
  writeQueues.set(key, next);
  void next
    .finally(() => {
      if (writeQueues.get(key) === next) writeQueues.delete(key);
    })
    .catch(() => {});
  return next;
}
async function readMap<T>(key: string): Promise<Record<string, T>> {
  const raw = await AsyncStorage.getItem(key),
    data = raw === null ? {} : JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("INVALID_STORAGE_MAP");
  return data;
}
const mutateMap = <T>(key: string, mutate: (data: Record<string, T>) => void) =>
  serialWrite(key, async () => {
    const data = await readMap<T>(key);
    mutate(data);
    await AsyncStorage.setItem(key, JSON.stringify(data));
  });
const clearMap = (key: string) => serialWrite(key, () => AsyncStorage.removeItem(key));
const waitWrites = async (key: string) => {
  await writeQueues.get(key)?.catch(() => {});
};
function scopedRemote<T>(namespace: string, fn: () => Promise<T>): Promise<T> {
  const base = api.baseURL,
    session = api.sessionScopeKey,
    scope = storageConfig.scope,
    type = storageConfig.getStorageType();
  return serialWrite(namespace + JSON.stringify([base, scope, type]), async () => {
    if (
      base !== api.baseURL ||
      session !== api.sessionScopeKey ||
      scope !== storageConfig.scope ||
      type !== storageConfig.getStorageType()
    )
      throw Error("STALE_STORAGE_SCOPE");
    return fn();
  });
}
const requireSuccess = (x: { success: boolean }) => {
  if (!x?.success) throw Error("STORAGE_WRITE_FAILED");
};

// --- PlayerSettingsManager (Uses AsyncStorage) ---
export class PlayerSettingsManager {
  static async getAll(): Promise<Record<string, PlayerSettings>> {
    try {
      const key = storageConfig.scopedKey(STORAGE_KEYS.PLAYER_SETTINGS);
      await waitWrites(key);
      return await readMap<PlayerSettings>(key);
    } catch (error) {
      logger.info("Failed to get all player settings:", error);
      return {};
    }
  }

  static async get(source: string, id: string): Promise<PlayerSettings | null> {
    const perfStart = performance.now();
    logger.info(`[PERF] PlayerSettingsManager.get START - source: ${source}, id: ${id}`);

    const allSettings = await this.getAll();
    const result = allSettings[generateKey(source, id)] || null;

    const perfEnd = performance.now();
    logger.info(`[PERF] PlayerSettingsManager.get END - took ${(perfEnd - perfStart).toFixed(2)}ms, found: ${!!result}`);

    return result;
  }

  static async save(source: string, id: string, settings: PlayerSettings): Promise<void> {
    const storageKey = storageConfig.scopedKey(STORAGE_KEYS.PLAYER_SETTINGS),
      key = generateKey(source, id);
    await mutateMap<PlayerSettings>(storageKey, (data) => {
      const updated: PlayerSettings = { ...data[key] };
      for (const field of ["introEndTime", "outroStartTime", "playbackRate"] as const) {
        if (Object.prototype.hasOwnProperty.call(settings, field)) {
          if (settings[field] === undefined) delete updated[field];
          else updated[field] = settings[field];
        }
      }
      if (Object.keys(updated).length) data[key] = updated;
      else delete data[key];
    });
  }
  static async remove(source: string, id: string): Promise<void> {
    await mutateMap<PlayerSettings>(storageConfig.scopedKey(STORAGE_KEYS.PLAYER_SETTINGS), (data) => {
      delete data[generateKey(source, id)];
    });
  }
  static async clearAll(): Promise<void> {
    await clearMap(storageConfig.scopedKey(STORAGE_KEYS.PLAYER_SETTINGS));
  }
}

// --- FavoriteManager (Dynamic: API or LocalStorage) ---
export class FavoriteManager {
  private static getStorageType() {
    return storageConfig.getStorageType();
  }

  static async getAll(): Promise<Record<string, Favorite>> {
    if (this.getStorageType() === "localstorage") {
      try {
        const key = storageConfig.scopedKey(STORAGE_KEYS.FAVORITES);
        await waitWrites(key);
        return await readMap<Favorite>(key);
      } catch (error) {
        logger.info("Failed to get all local favorites:", error);
        return {};
      }
    }
    return (await api.getFavorites()) as Record<string, Favorite>;
  }

  static async save(source: string, id: string, item: Favorite): Promise<void> {
    const key = generateKey(source, id);
    if (this.getStorageType() === "localstorage")
      return mutateMap<Favorite>(storageConfig.scopedKey(STORAGE_KEYS.FAVORITES), (data) => {
        data[key] = { ...item, save_time: Date.now() };
      });
    await scopedRemote("favorite:", async () => requireSuccess(await api.addFavorite(key, item)));
  }
  static async remove(source: string, id: string): Promise<void> {
    const key = generateKey(source, id);
    if (this.getStorageType() === "localstorage")
      return mutateMap<Favorite>(storageConfig.scopedKey(STORAGE_KEYS.FAVORITES), (data) => {
        delete data[key];
      });
    await scopedRemote("favorite:", async () => requireSuccess(await api.deleteFavorite(key)));
  }
  static async isFavorited(source: string, id: string): Promise<boolean> {
    const key = generateKey(source, id);
    if (this.getStorageType() === "localstorage") return !!(await this.getAll())[key];
    return (await api.getFavorites(key)) !== null;
  }
  static async toggle(source: string, id: string, item: Favorite): Promise<boolean> {
    const key = generateKey(source, id);
    if (this.getStorageType() === "localstorage") {
      const local = storageConfig.scopedKey(STORAGE_KEYS.FAVORITES);
      return serialWrite(local, async () => {
        const data = await readMap<Favorite>(local),
          next = !data[key];
        if (next) data[key] = { ...item, save_time: Date.now() };
        else delete data[key];
        await AsyncStorage.setItem(local, JSON.stringify(data));
        return next;
      });
    }
    const session = api.sessionScopeKey,
      scope = storageConfig.scope;
    return scopedRemote("favorite:", async () => {
      const next = (await api.getFavorites(key)) === null;
      if (session !== api.sessionScopeKey || scope !== storageConfig.scope) throw Error("STALE_STORAGE_SCOPE");
      requireSuccess(next ? await api.addFavorite(key, item) : await api.deleteFavorite(key));
      return next;
    });
  }
  static async clearAll(): Promise<void> {
    if (this.getStorageType() === "localstorage") return clearMap(storageConfig.scopedKey(STORAGE_KEYS.FAVORITES));
    await scopedRemote("favorite:", async () => requireSuccess(await api.deleteFavorite()));
  }
}

// --- PlayRecordManager (Dynamic: API or LocalStorage) ---
export class PlayRecordManager {
  private static getStorageType() {
    return storageConfig.getStorageType();
  }

  private static async readScoped(): Promise<[Record<string, PlayRecord>, Record<string, PlayerSettings>]> {
    const local = this.getStorageType() === "localstorage",
      base = api.baseURL,
      session = api.sessionScopeKey,
      scope = storageConfig.scope,
      type = this.getStorageType();
    const history = storageConfig.scopedKey(STORAGE_KEYS.PLAY_RECORDS),
      settings = storageConfig.scopedKey(STORAGE_KEYS.PLAYER_SETTINGS);
    const current = () =>
      session === api.sessionScopeKey && scope === storageConfig.scope && type === this.getStorageType();
    const [records, prefs] = await Promise.all([
      (async () => {
        await waitWrites(local ? history : "remote:" + JSON.stringify([base, scope, type]));
        if (!current()) throw Error("STALE_STORAGE_SCOPE");
        return local ? readMap<PlayRecord>(history) : api.getPlayRecords();
      })(),
      (async () => {
        await waitWrites(settings);
        return readMap<PlayerSettings>(settings).catch(() => ({} as Record<string, PlayerSettings>));
      })(),
    ]);
    if (!current()) throw Error("STALE_STORAGE_SCOPE");
    return [records, prefs];
  }
  static async getAll(): Promise<Record<string, PlayRecord>> {
    const [records, prefs] = await this.readScoped();
    return Object.fromEntries(Object.entries(records).map(([key, record]) => [key, { ...record, ...prefs[key] }]));
  }
  static async getWithSettings(source: string, id: string): Promise<[PlayRecord | null, PlayerSettings | null]> {
    const [records, prefs] = await this.readScoped(),
      key = generateKey(source, id);
    return [records[key] ? { ...records[key], ...prefs[key] } : null, prefs[key] || null];
  }

  static async save(source: string, id: string, record: Omit<PlayRecord, "save_time">): Promise<void> {
    const key = generateKey(source, id),
      storageType = this.getStorageType(),
      scope = storageConfig.scope,
      base = api.baseURL,
      session = api.sessionScopeKey;
    const localKey = storageConfig.scopedKey(STORAGE_KEYS.PLAY_RECORDS);
    const hasIntro = Object.prototype.hasOwnProperty.call(record, "introEndTime");
    const hasOutro = Object.prototype.hasOwnProperty.call(record, "outroStartTime");
    const { introEndTime, outroStartTime, ...apiRecord } = record;
    const settingsPatch: PlayerSettings = {
      ...(hasIntro ? { introEndTime } : {}),
      ...(hasOutro ? { outroStartTime } : {}),
    };
    const settingsWrite =
      hasIntro || hasOutro ? PlayerSettingsManager.save(source, id, settingsPatch) : Promise.resolve();
    const write =
      storageType === "localstorage"
        ? mutateMap<PlayRecord>(localKey, (data) => {
            data[key] = { ...data[key], ...apiRecord, save_time: Date.now() };
          })
        : serialWrite("remote:" + JSON.stringify([base, scope, storageType]), async () => {
            if (
              api.baseURL !== base ||
              api.sessionScopeKey !== session ||
              storageConfig.scope !== scope ||
              this.getStorageType() !== storageType
            )
              throw Error("STALE_STORAGE_SCOPE");
            const receipt = await api.savePlayRecord(key, apiRecord);
            if (receipt?.success !== true) throw Error("PLAY_RECORD_SAVE_FAILED");
          });
    await Promise.all([settingsWrite, write]);
  }

  static async get(source: string, id: string): Promise<PlayRecord | null> {
    return (await this.getWithSettings(source, id))[0];
  }

  // Strict history reads for management: never report an unreadable store as empty.
  static async getHistory(): Promise<Record<string, PlayRecord>> {
    const local = this.getStorageType() === "localstorage";
    const key = storageConfig.scopedKey(STORAGE_KEYS.PLAY_RECORDS),
      scope = storageConfig.scope,
      session = api.sessionScopeKey,
      type = this.getStorageType();
    await waitWrites(local ? key : "remote:" + JSON.stringify([api.baseURL, scope, type]));
    if (scope !== storageConfig.scope || session !== api.sessionScopeKey || type !== this.getStorageType())
      throw Error("STALE_STORAGE_SCOPE");
    const raw = local ? await AsyncStorage.getItem(key) : null;
    const records = local ? (raw === null ? {} : JSON.parse(raw)) : await api.getPlayRecords();
    if (scope !== storageConfig.scope || session !== api.sessionScopeKey || type !== this.getStorageType())
      throw Error("STALE_STORAGE_SCOPE");
    if (!records || typeof records !== "object" || Array.isArray(records)) throw Error("INVALID_HISTORY");
    return records;
  }

  // History-only operations preserve separate playback preferences.
  static async removeHistory(source: string, id: string): Promise<void> {
    const key = generateKey(source, id);
    if (this.getStorageType() === "localstorage") {
      const localKey = storageConfig.scopedKey(STORAGE_KEYS.PLAY_RECORDS);
      await mutateMap<PlayRecord>(localKey, (records) => {
        delete records[key];
      });
    } else {
      const base = api.baseURL,
        scope = storageConfig.scope,
        type = this.getStorageType(),
        session = api.sessionScopeKey;
      await serialWrite("remote:" + JSON.stringify([base, scope, type]), async () => {
        if (
          api.baseURL !== base ||
          api.sessionScopeKey !== session ||
          storageConfig.scope !== scope ||
          this.getStorageType() !== type
        )
          throw Error("STALE_STORAGE_SCOPE");
        const receipt = await api.deletePlayRecord(key);
        if (receipt?.success !== true) throw Error("HISTORY_DELETE_FAILED");
      });
    }
  }

  static async clearHistory(): Promise<void> {
    if (this.getStorageType() === "localstorage") {
      await clearMap(storageConfig.scopedKey(STORAGE_KEYS.PLAY_RECORDS));
    } else {
      const base = api.baseURL,
        scope = storageConfig.scope,
        type = this.getStorageType(),
        session = api.sessionScopeKey;
      await serialWrite("remote:" + JSON.stringify([base, scope, type]), async () => {
        if (
          api.baseURL !== base ||
          api.sessionScopeKey !== session ||
          storageConfig.scope !== scope ||
          this.getStorageType() !== type
        )
          throw Error("STALE_STORAGE_SCOPE");
        const receipt = await api.deletePlayRecord();
        if (receipt?.success !== true) throw Error("HISTORY_CLEAR_FAILED");
      });
    }
  }

  static async remove(source: string, id: string): Promise<void> {
    await Promise.all([PlayerSettingsManager.remove(source, id), this.removeHistory(source, id)]);
  }
  static async clearAll(): Promise<void> {
    await Promise.all([PlayerSettingsManager.clearAll(), this.clearHistory()]);
  }
}

// --- SearchHistoryManager (Dynamic: API or LocalStorage) ---
export class SearchHistoryManager {
  private static getStorageType() {
    return storageConfig.getStorageType();
  }

  static async get(): Promise<string[]> {
    if (this.getStorageType() === "localstorage") {
      try {
        const key = storageConfig.scopedKey(STORAGE_KEYS.SEARCH_HISTORY);
        await waitWrites(key);
        const data = await AsyncStorage.getItem(key);
        return data ? JSON.parse(data) : [];
      } catch (error) {
        logger.info("Failed to get local search history:", error);
        return [];
      }
    }
    return api.getSearchHistory();
  }

  static async add(keyword: string): Promise<void> {
    const trimmed = keyword.trim();
    if (!trimmed) return;

    if (this.getStorageType() === "localstorage") {
      const key = storageConfig.scopedKey(STORAGE_KEYS.SEARCH_HISTORY);
      await serialWrite(key, async () => {
        const raw = await AsyncStorage.getItem(key),
          history = raw === null ? [] : JSON.parse(raw);
        if (!Array.isArray(history)) throw Error("INVALID_SEARCH_HISTORY");
        await AsyncStorage.setItem(key, JSON.stringify([trimmed, ...history.filter((k) => k !== trimmed)].slice(0, 20)));
      });
      return;
    }
    await scopedRemote("search-history:", () => api.addSearchHistory(trimmed));
  }

  static async clear(): Promise<void> {
    if (this.getStorageType() === "localstorage") {
      await clearMap(storageConfig.scopedKey(STORAGE_KEYS.SEARCH_HISTORY));
      return;
    }
    await scopedRemote("search-history:", async () => requireSuccess(await api.deleteSearchHistory()));
  }
}

// --- SettingsManager (Uses AsyncStorage) ---
export class SettingsManager {
  static async get(): Promise<AppSettings> {
    const defaultSettings: AppSettings = {
      apiBaseUrl: "",
      remoteInputEnabled: true,
      videoSource: {
        enabledAll: true,
        sources: {},
      },
      m3uUrl: "",
    };
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEYS.SETTINGS);
      return data ? { ...defaultSettings, ...JSON.parse(data) } : defaultSettings;
    } catch (error) {
      logger.info("Failed to get settings:", error);
      return defaultSettings;
    }
  }

  static async save(settings: Partial<AppSettings>): Promise<void> {
    const currentSettings = await this.get();
    const updatedSettings = { ...currentSettings, ...settings };
    await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updatedSettings));
  }

  static async reset(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEYS.SETTINGS);
  }
}

// --- LegacySessionManager ---
// Stores ONLY a secret-free, origin-scoped local hint indicating that a legacy server login
// previously occurred on this baseURL.
// SECURITY CONTRACT: A local `active: true` hint NEVER proves that the remote server session is
// still valid; callers (authStore.checkLoginStatus) MUST verify with the server (`api.verifyLegacySession`)
// to detect expired cookies, server restarts, or revoked sessions.
export class LegacySessionManager {
  static async markAuthenticated(baseURL: string): Promise<CredentialStorageStatus> {
    if (!baseURL) return "write_failed";
    const payload = JSON.stringify({ active: true, baseURL, updatedAt: Date.now() });
    const keychain = getNativeKeychainBridge();
    try {
      if (keychain?.writeSecureItem) {
        const written = await keychain.writeSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION, payload);
        if (written !== true) {
          return "write_failed";
        }
      } else {
        await AsyncStorage.setItem(STORAGE_KEYS.LEGACY_SESSION_STATE, payload);
      }
    } catch (error) {
      logger.warn("Failed to persist legacy session hint:", error);
      return "write_failed";
    }

    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_COOKIE_KEY);
      return "ok";
    } catch (error) {
      logger.warn("Failed to delete legacy raw authCookies entry:", error);
      return "delete_failed";
    }
  }

  static async hasLocalSessionHint(baseURL: string): Promise<boolean> {
    if (!baseURL) return false;
    const keychain = getNativeKeychainBridge();
    try {
      const rawState = keychain?.readSecureItem
        ? await keychain.readSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION)
        : await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_SESSION_STATE);

      if (rawState) {
        const parsed = JSON.parse(rawState);
        if (parsed?.active === true && parsed.baseURL === baseURL) {
          return true;
        }
      }

      // Upgrade path: if legacy raw "authCookies" exists in AsyncStorage, convert it into a
      // secret-free local hint ONLY if writing the hint succeeds (never claiming server validity).
      const legacyRawCookie = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_AUTH_COOKIE_KEY);
      if (typeof legacyRawCookie === "string" && legacyRawCookie.trim().length > 0) {
        const status = await this.markAuthenticated(baseURL);
        return status === "ok" || status === "delete_failed";
      }
    } catch (error) {
      logger.info("Failed to inspect legacy session hint:", error);
    }
    return false;
  }

  // Alias preserved for compatibility; returns ONLY the local hint, never authoritative server state.
  static async hasActiveSession(baseURL: string): Promise<boolean> {
    return this.hasLocalSessionHint(baseURL);
  }

  static async clear(expectedBaseURL?: string): Promise<CredentialStorageStatus> {
    const keychain = getNativeKeychainBridge();
    let deleteFailed = false;

    if (expectedBaseURL) {
      try {
        const currentRaw = keychain?.readSecureItem
          ? await keychain.readSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION)
          : await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_SESSION_STATE);
        if (currentRaw) {
          const parsed = JSON.parse(currentRaw);
          if (parsed?.baseURL && parsed.baseURL !== expectedBaseURL) {
            return "ok";
          }
        }
      } catch {
        // Proceed with cleanup if stored hint cannot be parsed.
      }
    }

    if (keychain?.deleteSecureItem) {
      try {
        const removed = await keychain.deleteSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION);
        if (removed === false) deleteFailed = true;
      } catch (error) {
        logger.warn("Failed to delete Keychain legacy session hint:", error);
        deleteFailed = true;
      }
    }
    try {
      await Promise.all([
        AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_SESSION_STATE),
        AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_COOKIE_KEY),
      ]);
    } catch (error) {
      logger.warn("Failed to clear AsyncStorage legacy session hint:", error);
      deleteFailed = true;
    }
    return deleteFailed ? "delete_failed" : "ok";
  }
}

// --- LoginCredentialsManager ---
// Explicitly distinguishes `unsupported`, `read_failed`, `write_failed`, `delete_failed`, `migrated`, and `ok`.
// Never deletes legacy `mytv_login_credentials` or claims `migrated` when secure storage is unsupported or fails to write.
// Credentials saved by an explicit login in the current runtime (`hasAuthoritativeRuntimeCredentials`) ALWAYS take
// priority over stale persisted/legacy credentials without writing new plaintext passwords to AsyncStorage.
let memoryCredentials: LoginCredentials | null = null;
let hasAuthoritativeRuntimeCredentials = false;
let authoritativeRuntimeStatus: CredentialStorageStatus = "ok";
let lastCredentialStatus: CredentialStorageStatus = "ok";
let writeRevision = 0;

function parseCredentials(raw: string | null | undefined): LoginCredentials | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.username === "string" &&
      typeof parsed.password === "string"
    ) {
      return { username: parsed.username, password: parsed.password };
    }
  } catch {
    // Ignore malformed stored credential JSON.
  }
  return null;
}

async function writeToSecureBackend(
  backend: SecureStorageBackend,
  payload: string
): Promise<{ ok: boolean; error?: string }> {
  if (backend === "keychain") {
    const keychain = getNativeKeychainBridge();
    if (!keychain?.writeSecureItem) return { ok: false, error: "KEYCHAIN_UNSUPPORTED" };
    try {
      const saved = await keychain.writeSecureItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS, payload);
      return saved === true ? { ok: true } : { ok: false, error: "KEYCHAIN_WRITE_RETURNED_FALSE" };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "KEYCHAIN_WRITE_REJECTED" };
    }
  }
  if (backend === "web_session") {
    const webSession = getWebSessionStorage();
    if (!webSession) return { ok: false, error: "WEB_SESSION_UNSUPPORTED" };
    try {
      webSession.setItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS, payload);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "WEB_SESSION_WRITE_FAILED" };
    }
  }
  return { ok: false, error: "SECURE_STORAGE_UNSUPPORTED" };
}

export class LoginCredentialsManager {
  static getBackend(): SecureStorageBackend {
    return detectSecureBackend();
  }

  static getLastStatus(): CredentialStorageStatus {
    return lastCredentialStatus;
  }

  static getWriteRevision(): number {
    return writeRevision;
  }

  static async getWithStatus(): Promise<CredentialOperationResult> {
    const backend = detectSecureBackend();

    // Priority 1: Credentials explicitly saved by a successful login in this runtime must NEVER
    // be overwritten by stale Keychain entries or unpurged legacy AsyncStorage credentials.
    if (hasAuthoritativeRuntimeCredentials && memoryCredentials) {
      const currentCopy: LoginCredentials = { ...memoryCredentials };
      const activeRevision = writeRevision;
      if (
        (backend === "keychain" || backend === "web_session") &&
        authoritativeRuntimeStatus === "write_failed"
      ) {
        const retryWrite = await writeToSecureBackend(backend, JSON.stringify(currentCopy));
        if (retryWrite.ok) {
          try {
            await Promise.all([
              AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
              AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
            ]);
            if (writeRevision === activeRevision) {
              authoritativeRuntimeStatus = "ok";
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : "LEGACY_CLEANUP_DELETE_FAILED";
            if (writeRevision === activeRevision) {
              authoritativeRuntimeStatus = "delete_failed";
              lastCredentialStatus = "delete_failed";
            }
            return { status: "delete_failed", credentials: currentCopy, error: message };
          }
        } else {
          if (writeRevision === activeRevision) {
            lastCredentialStatus = "write_failed";
          }
          return { status: "write_failed", credentials: currentCopy, error: retryWrite.error };
        }
      } else if (
        (backend === "keychain" || backend === "web_session") &&
        authoritativeRuntimeStatus === "delete_failed"
      ) {
        try {
          await Promise.all([
            AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
            AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
          ]);
          if (writeRevision === activeRevision) {
            authoritativeRuntimeStatus = "ok";
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "LEGACY_CLEANUP_DELETE_FAILED";
          if (writeRevision === activeRevision) {
            lastCredentialStatus = "delete_failed";
          }
          return { status: "delete_failed", credentials: currentCopy, error: message };
        }
      }
      const effectiveStatus: CredentialStorageStatus =
        backend === "unsupported" ? "unsupported" : authoritativeRuntimeStatus;
      if (writeRevision === activeRevision) {
        lastCredentialStatus = effectiveStatus;
      }
      return { status: effectiveStatus, credentials: currentCopy };
    }

    if (backend === "keychain") {
      const keychain = getNativeKeychainBridge()!;
      let secureRaw: string | null = null;
      try {
        secureRaw = (await keychain.readSecureItem!(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS)) ?? null;
      } catch (error) {
        const message = error instanceof Error ? error.message : "KEYCHAIN_READ_FAILED";
        logger.warn("Keychain credential read failed:", message);
        lastCredentialStatus = "read_failed";
        return { status: "read_failed", credentials: null, error: message };
      }

      if (secureRaw !== null) {
        const secureCreds = parseCredentials(secureRaw);
        if (!secureCreds) {
          lastCredentialStatus = "read_failed";
          return { status: "read_failed", credentials: null, error: "CORRUPT_KEYCHAIN_CREDENTIALS" };
        }
        if (!hasAuthoritativeRuntimeCredentials) {
          memoryCredentials = { ...secureCreds };
        }
        try {
          const leftover = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
          if (leftover !== null) {
            await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "LEGACY_DELETE_FAILED";
          lastCredentialStatus = "delete_failed";
          return { status: "delete_failed", credentials: { ...secureCreds }, error: message };
        }
        lastCredentialStatus = "ok";
        return { status: "ok", credentials: { ...secureCreds } };
      }
    } else if (backend === "web_session") {
      const webSession = getWebSessionStorage()!;
      try {
        const raw = webSession.getItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS);
        if (raw !== null) {
          const webCreds = parseCredentials(raw);
          if (!webCreds) {
            lastCredentialStatus = "read_failed";
            return { status: "read_failed", credentials: null, error: "CORRUPT_WEB_SESSION_CREDENTIALS" };
          }
          if (!hasAuthoritativeRuntimeCredentials) {
            memoryCredentials = { ...webCreds };
          }
          lastCredentialStatus = "ok";
          return { status: "ok", credentials: { ...webCreds } };
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "WEB_SESSION_READ_FAILED";
        lastCredentialStatus = "read_failed";
        return { status: "read_failed", credentials: null, error: message };
      }
    }

    let legacyRaw: string | null = null;
    try {
      legacyRaw = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "LEGACY_READ_FAILED";
      logger.warn("Failed to read legacy credentials:", message);
      lastCredentialStatus = "read_failed";
      return { status: "read_failed", credentials: null, error: message };
    }

    if (legacyRaw !== null) {
      const legacyCreds = parseCredentials(legacyRaw);
      if (!legacyCreds) {
        lastCredentialStatus = "read_failed";
        return { status: "read_failed", credentials: null, error: "CORRUPT_LEGACY_CREDENTIALS" };
      }

      if (backend === "unsupported") {
        if (!hasAuthoritativeRuntimeCredentials) {
          memoryCredentials = { ...legacyCreds };
        }
        lastCredentialStatus = "unsupported";
        return {
          status: "unsupported",
          credentials: { ...legacyCreds },
          error: "SECURE_STORAGE_UNSUPPORTED",
        };
      }

      const writeOutcome = await writeToSecureBackend(backend, JSON.stringify(legacyCreds));
      if (!writeOutcome.ok) {
        if (!hasAuthoritativeRuntimeCredentials) {
          memoryCredentials = { ...legacyCreds };
        }
        logger.error("Refusing to purge legacy credentials after secure write failure:", writeOutcome.error);
        lastCredentialStatus = "write_failed";
        return {
          status: "write_failed",
          credentials: { ...legacyCreds },
          error: writeOutcome.error,
        };
      }

      try {
        await Promise.all([
          AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
          AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
        ]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "LEGACY_DELETE_FAILED";
        if (!hasAuthoritativeRuntimeCredentials) {
          memoryCredentials = { ...legacyCreds };
        }
        lastCredentialStatus = "delete_failed";
        return {
          status: "delete_failed",
          credentials: { ...legacyCreds },
          error: message,
        };
      }

      if (!hasAuthoritativeRuntimeCredentials) {
        memoryCredentials = { ...legacyCreds };
      }
      lastCredentialStatus = "migrated";
      return { status: "migrated", credentials: { ...legacyCreds } };
    }

    if (memoryCredentials) {
      const status: CredentialStorageStatus = backend === "unsupported" ? "unsupported" : "ok";
      lastCredentialStatus = status;
      return { status, credentials: { ...memoryCredentials } };
    }

    try {
      const usernameHint = await AsyncStorage.getItem(STORAGE_KEYS.LOGIN_USERNAME_HINT);
      if (typeof usernameHint === "string" && usernameHint.trim()) {
        const status: CredentialStorageStatus = backend === "unsupported" ? "unsupported" : "ok";
        lastCredentialStatus = status;
        return { status, credentials: { username: usernameHint, password: "" } };
      }
    } catch {
      // Ignore optional hint read error.
    }

    const idleStatus: CredentialStorageStatus = backend === "unsupported" ? "unsupported" : "ok";
    lastCredentialStatus = idleStatus;
    return { status: idleStatus, credentials: null };
  }

  static async get(): Promise<LoginCredentials | null> {
    const res = await this.getWithStatus();
    return res.credentials ?? null;
  }

  static async saveWithStatus(credentials: LoginCredentials): Promise<CredentialOperationResult> {
    const sanitized: LoginCredentials = {
      username: credentials.username || "",
      password: credentials.password || "",
    };
    const capturedRevision = ++writeRevision;
    memoryCredentials = { ...sanitized };
    hasAuthoritativeRuntimeCredentials = true;
    const initialBackend = detectSecureBackend();
    authoritativeRuntimeStatus = initialBackend === "unsupported" ? "unsupported" : "ok";

    return serialWrite("__orion_login_creds__", async () => {
      const backend = detectSecureBackend();
      if (writeRevision !== capturedRevision) {
        return { status: lastCredentialStatus, credentials: { ...sanitized } };
      }

      if (backend === "unsupported") {
        authoritativeRuntimeStatus = "unsupported";
        try {
          if (sanitized.username) {
            await AsyncStorage.setItem(STORAGE_KEYS.LOGIN_USERNAME_HINT, sanitized.username);
          } else {
            await AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "HINT_WRITE_FAILED";
          if (writeRevision === capturedRevision) {
            authoritativeRuntimeStatus = "write_failed";
            lastCredentialStatus = "write_failed";
          }
          return { status: "write_failed", credentials: { ...sanitized }, error: message };
        }
        if (writeRevision === capturedRevision) {
          lastCredentialStatus = "unsupported";
        }
        return { status: "unsupported", credentials: { ...sanitized } };
      }

      const writeOutcome = await writeToSecureBackend(backend, JSON.stringify(sanitized));
      if (!writeOutcome.ok) {
        logger.error("Failed to write credentials to secure storage:", writeOutcome.error);
        if (writeRevision === capturedRevision) {
          authoritativeRuntimeStatus = "write_failed";
          lastCredentialStatus = "write_failed";
        }
        return { status: "write_failed", credentials: { ...sanitized }, error: writeOutcome.error };
      }

      try {
        await Promise.all([
          AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
          AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
        ]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "LEGACY_CLEANUP_DELETE_FAILED";
        if (writeRevision === capturedRevision) {
          authoritativeRuntimeStatus = "delete_failed";
          lastCredentialStatus = "delete_failed";
        }
        return { status: "delete_failed", credentials: { ...sanitized }, error: message };
      }

      if (writeRevision === capturedRevision) {
        authoritativeRuntimeStatus = "ok";
        lastCredentialStatus = "ok";
      }
      return { status: "ok", credentials: { ...sanitized } };
    });
  }

  static async save(credentials: LoginCredentials): Promise<void> {
    await this.saveWithStatus(credentials);
  }

  static async clearWithStatus(): Promise<CredentialOperationResult> {
    const capturedRevision = ++writeRevision;
    memoryCredentials = null;
    hasAuthoritativeRuntimeCredentials = false;
    authoritativeRuntimeStatus = "ok";

    return serialWrite("__orion_login_creds__", async () => {
      if (writeRevision !== capturedRevision) {
        return { status: lastCredentialStatus, credentials: null };
      }
      const backend = detectSecureBackend();
      let deleteFailed = false;
      let firstError: string | undefined;

      if (backend === "keychain") {
        const keychain = getNativeKeychainBridge()!;
        try {
          const deleted = await keychain.deleteSecureItem!(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS);
          if (deleted === false) {
            deleteFailed = true;
            firstError = "KEYCHAIN_DELETE_RETURNED_FALSE";
          }
        } catch (error) {
          deleteFailed = true;
          firstError = error instanceof Error ? error.message : "KEYCHAIN_DELETE_REJECTED";
        }
      } else if (backend === "web_session") {
        const webSession = getWebSessionStorage()!;
        try {
          webSession.removeItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS);
        } catch (error) {
          deleteFailed = true;
          firstError = error instanceof Error ? error.message : "WEB_SESSION_DELETE_FAILED";
        }
      }

      try {
        await Promise.all([
          AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
          AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
        ]);
      } catch (error) {
        deleteFailed = true;
        firstError = firstError ?? (error instanceof Error ? error.message : "ASYNC_STORAGE_DELETE_FAILED");
      }

      const status: CredentialStorageStatus = deleteFailed
        ? "delete_failed"
        : backend === "unsupported"
          ? "unsupported"
          : "ok";
      if (writeRevision === capturedRevision) {
        lastCredentialStatus = status;
      }
      return { status, credentials: null, error: firstError };
    });
  }

  static async clear(): Promise<void> {
    await this.clearWithStatus();
  }
}

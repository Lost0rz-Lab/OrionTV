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

type SecureKeychainBridge = {
  readSecureItem?: (key: string) => Promise<string | null>;
  writeSecureItem?: (key: string, value: string) => Promise<boolean>;
  deleteSecureItem?: (key: string) => Promise<boolean>;
};

function getNativeKeychainBridge(): SecureKeychainBridge | undefined {
  const bridge = NativeModules?.OrionSessionCookies as SecureKeychainBridge | undefined;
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
// Replaces raw Set-Cookie persistence ("authCookies") in AsyncStorage with a secret-free
// origin-scoped session marker (stored in OS Keychain when available), transparently migrating
// and scrubbing legacy "authCookies" entries on upgrade without dropping active sessions.
export class LegacySessionManager {
  static async markAuthenticated(baseURL: string): Promise<void> {
    if (!baseURL) return;
    const payload = JSON.stringify({ active: true, baseURL, updatedAt: Date.now() });
    const keychain = getNativeKeychainBridge();
    try {
      if (keychain?.writeSecureItem) {
        await keychain.writeSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION, payload);
      } else {
        await AsyncStorage.setItem(STORAGE_KEYS.LEGACY_SESSION_STATE, payload);
      }
      await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_COOKIE_KEY);
    } catch (error) {
      logger.warn("Failed to persist legacy session state:", error);
    }
  }

  static async hasActiveSession(baseURL: string): Promise<boolean> {
    if (!baseURL) return false;
    const keychain = getNativeKeychainBridge();
    try {
      const rawState = keychain?.readSecureItem
        ? await keychain.readSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION)
        : await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_SESSION_STATE);

      if (rawState) {
        const parsed = JSON.parse(rawState);
        if (parsed?.active === true && (!parsed.baseURL || parsed.baseURL === baseURL)) {
          return true;
        }
      }

      // Lossless one-time upgrade migration: if legacy raw "authCookies" exists, migrate to
      // secret-free session marker and immediately purge raw cookie value from AsyncStorage.
      const legacyRawCookie = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_AUTH_COOKIE_KEY);
      if (typeof legacyRawCookie === "string" && legacyRawCookie.trim().length > 0) {
        await this.markAuthenticated(baseURL);
        return true;
      }
    } catch (error) {
      logger.info("Failed to inspect legacy session state:", error);
    }
    return false;
  }

  static async clear(): Promise<void> {
    const keychain = getNativeKeychainBridge();
    try {
      if (keychain?.deleteSecureItem) {
        await keychain.deleteSecureItem(STORAGE_KEYS.SECURE_LEGACY_SESSION);
      }
      await Promise.all([
        AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_SESSION_STATE),
        AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_COOKIE_KEY),
      ]);
    } catch (error) {
      logger.warn("Failed to clear legacy session state:", error);
    }
  }
}

// --- LoginCredentialsManager ---
// Uses native OS Keychain (tvOS Security.framework via OrionSessionCookies) or Web sessionStorage.
// When no hardware Keychain bridge is present (e.g. non-tvOS RN runtime), passwords are kept only in
// process memory for runtime 401 session recovery while only the non-secret username hint is stored
// on disk, and legacy plaintext "mytv_login_credentials" in AsyncStorage is migrated & purged.
let memoryCredentials: LoginCredentials | null = null;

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

export class LoginCredentialsManager {
  static async get(): Promise<LoginCredentials | null> {
    try {
      const keychain = getNativeKeychainBridge();
      if (keychain?.readSecureItem) {
        const secureRaw = await keychain.readSecureItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS);
        const secureCreds = parseCredentials(secureRaw);
        if (secureCreds) {
          memoryCredentials = secureCreds;
          return { ...secureCreds };
        }
      }

      const webSession = getWebSessionStorage();
      if (webSession) {
        const webCreds = parseCredentials(webSession.getItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS));
        if (webCreds) {
          memoryCredentials = webCreds;
          return { ...webCreds };
        }
      }

      // Check and migrate legacy plaintext AsyncStorage credentials once on upgrade.
      const legacyRaw = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
      const legacyCreds = parseCredentials(legacyRaw);
      if (legacyCreds) {
        await this.save(legacyCreds);
        return { ...legacyCreds };
      }
      if (legacyRaw !== null) {
        await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
      }

      if (memoryCredentials) {
        return { ...memoryCredentials };
      }

      const usernameHint = await AsyncStorage.getItem(STORAGE_KEYS.LOGIN_USERNAME_HINT);
      if (typeof usernameHint === "string" && usernameHint.trim()) {
        return { username: usernameHint, password: "" };
      }
      return null;
    } catch (error) {
      logger.info("Failed to get login credentials:", error);
      return null;
    }
  }

  static async save(credentials: LoginCredentials): Promise<void> {
    try {
      const sanitized: LoginCredentials = {
        username: credentials.username || "",
        password: credentials.password || "",
      };
      memoryCredentials = { ...sanitized };

      const keychain = getNativeKeychainBridge();
      if (keychain?.writeSecureItem) {
        const saved = await keychain.writeSecureItem(
          STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS,
          JSON.stringify(sanitized)
        );
        if (saved) {
          await Promise.all([
            AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
            AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
          ]);
          return;
        }
      }

      const webSession = getWebSessionStorage();
      if (webSession) {
        webSession.setItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS, JSON.stringify(sanitized));
        await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
        return;
      }

      // Fallback when no OS Keychain is present: never write plaintext password to AsyncStorage;
      // persist only the non-sensitive username hint and purge legacy plaintext credentials.
      if (sanitized.username) {
        await AsyncStorage.setItem(STORAGE_KEYS.LOGIN_USERNAME_HINT, sanitized.username);
      } else {
        await AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT);
      }
      await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS);
    } catch (error) {
      logger.error("Failed to save login credentials:", error);
    }
  }

  static async clear(): Promise<void> {
    memoryCredentials = null;
    try {
      const keychain = getNativeKeychainBridge();
      if (keychain?.deleteSecureItem) {
        await keychain.deleteSecureItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS);
      }
      const webSession = getWebSessionStorage();
      if (webSession) {
        webSession.removeItem(STORAGE_KEYS.SECURE_LOGIN_CREDENTIALS);
      }
      await Promise.all([
        AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_LOGIN_CREDENTIALS),
        AsyncStorage.removeItem(STORAGE_KEYS.LOGIN_USERNAME_HINT),
      ]);
    } catch (error) {
      logger.error("Failed to clear login credentials:", error);
    }
  }
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules } from "react-native";
import { api } from "../api";
import {
  PlayRecordManager,
  PlayerSettingsManager,
  FavoriteManager,
  SearchHistoryManager,
  LoginCredentialsManager,
  LegacySessionManager,
} from "../storage";
import { storageConfig } from "../storageConfig";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("../../utils/Logger", () => ({
  __esModule: true,
  default: { withTag: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) },
}));

const disk = new Map<string, string>();
const scope = "https://tv.example.org/orion:viewer";
const history = () => storageConfig.scopedKey("mytv_play_records");
const prefs = () => storageConfig.scopedKey("mytv_player_settings");
const favorite = () => storageConfig.scopedKey("mytv_favorites");

beforeEach(() => {
  disk.clear();
  jest.clearAllMocks();
  storageConfig.setScope(scope);
  storageConfig.setStorageType("localstorage");
  (AsyncStorage.getItem as jest.Mock).mockImplementation(async (k: string) => disk.get(k) ?? null);
  (AsyncStorage.setItem as jest.Mock).mockImplementation(async (k: string, v: string) => {
    disk.set(k, v);
  });
  (AsyncStorage.removeItem as jest.Mock).mockImplementation(async (k: string) => {
    disk.delete(k);
  });
  disk.set(history(), JSON.stringify({ "a+1": { title: "one" }, "a+2": { title: "two" } }));
  disk.set(prefs(), JSON.stringify({ "a+1": { playbackRate: 1.5, introEndTime: 45 } }));
  disk.set(favorite(), JSON.stringify({ "a+1": { title: "one" } }));
});

afterEach(() => {
  jest.restoreAllMocks();
  storageConfig.setScope("");
  storageConfig.setStorageType(undefined);
});

test("delete a single history record, keeping preferences and favorites byte identical", async () => {
  const before = [disk.get(prefs()), disk.get(favorite())];
  await PlayRecordManager.removeHistory("a", "1");
  expect(await PlayRecordManager.getHistory()).toEqual({ "a+2": { title: "two" } });
  expect([disk.get(prefs()), disk.get(favorite())]).toEqual(before);
});

test("clear only current storage scope", async () => {
  const before = [disk.get(prefs()), disk.get(favorite())];
  const other = "mytv_play_records:" + encodeURIComponent("other");
  disk.set(other, '{"b+1":{}}');
  await PlayRecordManager.clearHistory();
  expect(await PlayRecordManager.getHistory()).toEqual({});
  expect(disk.get(other)).toBe('{"b+1":{}}');
  expect([disk.get(prefs()), disk.get(favorite())]).toEqual(before);
});

test("corrupt or unreadable history is not reported as empty", async () => {
  disk.set(history(), "");
  await expect(PlayRecordManager.getHistory()).rejects.toThrow();
  await expect(PlayRecordManager.removeHistory("a", "1")).rejects.toThrow();
  expect(disk.get(history())).toBe("");
  (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(Error("disk failure"));
  await expect(PlayRecordManager.getHistory()).rejects.toThrow("disk failure");
});

test("non-local storage deletion requires successful acknowledgement", async () => {
  storageConfig.setStorageType("redis");
  const spy = jest.spyOn(api, "deletePlayRecord").mockResolvedValue({ success: false });
  await expect(PlayRecordManager.removeHistory("a", "1")).rejects.toThrow("HISTORY_DELETE_FAILED");
  expect(spy).toHaveBeenCalledWith("a+1");
  await expect(PlayRecordManager.clearHistory()).rejects.toThrow("HISTORY_CLEAR_FAILED");
  expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
});

test("concurrent history writes preserve both records and playback rate", async () => {
  const record = {
    title: "new",
    source_name: "a",
    cover: "",
    index: 1,
    total_episodes: 1,
    play_time: 10,
    total_time: 100,
    year: "2024",
  };
  await Promise.all([PlayRecordManager.save("a", "1", record), PlayRecordManager.save("a", "3", record)]);
  const records = await PlayRecordManager.getHistory();
  expect(Object.keys(records).sort()).toEqual(["a+1", "a+2", "a+3"]);
  expect((await PlayerSettingsManager.get("a", "1"))?.playbackRate).toBe(1.5);
});

test("queued local writes retain the captured storage scope", async () => {
  const before = history();
  const record = {
    title: "new",
    source_name: "a",
    cover: "",
    index: 1,
    total_episodes: 1,
    play_time: 10,
    total_time: 100,
    year: "2024",
  };
  const pending = PlayRecordManager.save("a", "3", record);
  storageConfig.setScope("other");
  await pending;
  expect(JSON.parse(disk.get(before)!)["a+3"].title).toBe("new");
  expect(disk.has(history())).toBe(false);
});

test("concurrent favorites preserve independent writes and atomic double toggle", async () => {
  const item = { cover: "", title: "new", source_name: "a", total_episodes: 1, search_title: "new", year: "2024" };
  await Promise.all([FavoriteManager.save("a", "2", item), FavoriteManager.save("a", "3", item)]);
  expect(Object.keys(await FavoriteManager.getAll()).sort()).toEqual(["a+1", "a+2", "a+3"]);
  expect(await Promise.all([FavoriteManager.toggle("a", "4", item), FavoriteManager.toggle("a", "4", item)])).toEqual([
    true,
    false,
  ]);
  expect(await FavoriteManager.isFavorited("a", "4")).toBe(false);
});

test("queued search history uses captured scope and preserves concurrent adds", async () => {
  const key = storageConfig.scopedKey("mytv_search_history");
  const first = SearchHistoryManager.add("A"),
    second = SearchHistoryManager.add("B");
  storageConfig.setScope("other");
  await Promise.all([first, second]);
  expect(JSON.parse(disk.get(key)!)).toEqual(["B", "A"]);
  expect(await SearchHistoryManager.get()).toEqual([]);
});

test("history read observes queued final playback write and settings", async () => {
  const record = {
    title: "new",
    source_name: "a",
    cover: "",
    index: 1,
    total_episodes: 1,
    play_time: 51,
    total_time: 100,
    year: "2024",
  };
  const pending = PlayRecordManager.save("a", "1", record);
  const [actual, settings] = await PlayRecordManager.getWithSettings("a", "1");
  await pending;
  expect(actual?.play_time).toBe(51);
  expect(settings?.playbackRate).toBe(1.5);
});

test("migrates legacy AsyncStorage credentials and authCookies into OS Keychain and purges plaintext", async () => {
  const previousBridge = NativeModules.OrionSessionCookies;
  const keychain = new Map<string, string>();
  NativeModules.OrionSessionCookies = {
    readSecureItem: jest.fn(async (k: string) => keychain.get(k) ?? null),
    writeSecureItem: jest.fn(async (k: string, v: string) => {
      keychain.set(k, v);
      return true;
    }),
    deleteSecureItem: jest.fn(async (k: string) => {
      keychain.delete(k);
      return true;
    }),
  };

  try {
    await LoginCredentialsManager.clear();
    disk.set("mytv_login_credentials", JSON.stringify({ username: "miles", password: "pw1" }));
    disk.set("authCookies", "sid=c1; HttpOnly");

    const creds = await LoginCredentialsManager.get();
    expect(creds).toEqual({ username: "miles", password: "pw1" });
    expect(disk.has("mytv_login_credentials")).toBe(false);
    expect(keychain.get("orion_sec_login_credentials")).toContain("miles");

    const active = await LegacySessionManager.hasActiveSession("https://legacy.example.org");
    expect(active).toBe(true);
    expect(disk.has("authCookies")).toBe(false);
    expect(keychain.get("orion_sec_legacy_session")).not.toContain("sid=c1");

    await LoginCredentialsManager.clear();
    await LegacySessionManager.clear();
    expect(keychain.size).toBe(0);
  } finally {
    NativeModules.OrionSessionCookies = previousBridge;
  }
});

test("non-keychain fallback keeps password only in memory and never writes plaintext password to AsyncStorage", async () => {
  const previousBridge = NativeModules.OrionSessionCookies;
  NativeModules.OrionSessionCookies = undefined;
  try {
    await LoginCredentialsManager.clear();
    await LoginCredentialsManager.save({ username: "viewer1", password: "pw2" });
    expect(disk.has("mytv_login_credentials")).toBe(false);
    expect(disk.get("mytv_login_username_hint")).toBe("viewer1");
    for (const v of disk.values()) {
      expect(v).not.toContain("pw2");
    }
    expect(await LoginCredentialsManager.get()).toEqual({
      username: "viewer1",
      password: "pw2",
    });
    await LoginCredentialsManager.clear();
  } finally {
    NativeModules.OrionSessionCookies = previousBridge;
  }
});

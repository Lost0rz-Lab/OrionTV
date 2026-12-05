import { api } from "../../services/api";
import { storageConfig } from "../../services/storageConfig";
import { SettingsManager } from "../../services/storage";
import { useSettingsStore } from "../settingsStore";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true, default: { setItem: jest.fn(async () => {}), getItem: jest.fn(), removeItem: jest.fn() }
}));
jest.mock("../../services/storage", () => ({
  SettingsManager: { get: jest.fn(), save: jest.fn(async () => {}) },
  LoginCredentialsManager: { clear: jest.fn(async () => {}) }
}));
jest.mock("../../utils/Logger", () => ({
  __esModule: true, default: { withTag: () => ({ error: jest.fn() }) }
}));

const A = "https://first.example.org/orion";
const B = "https://second.example.org/orion";
const config = (name: string) => ({SiteName:name,StorageType:"localstorage",AuthRequired:true,ApiVersion:"libretv-orion-v1"});
const mockSettings = (base: string) => ({apiBaseUrl:base,m3uUrl:"",remoteInputEnabled:false,videoSource:{enabledAll:true,sources:{}}});

afterEach(() => { jest.restoreAllMocks(); });
test("editing does not change active address; opening settings preserves the authenticated scope", async () => {
  (SettingsManager.get as jest.Mock).mockResolvedValue(mockSettings(A));
  const fetch = jest.spyOn(api,"getServerConfig").mockResolvedValue(config("first"));
  await useSettingsStore.getState().loadSettings();
  storageConfig.setScope(A + ":viewer");
  await useSettingsStore.getState().loadSettings();
  expect(storageConfig.scope).toBe(A + ":viewer");
  useSettingsStore.getState().setApiBaseUrl(B);
  expect(useSettingsStore.getState().draftApiBaseUrl).toBe(B);
  expect(useSettingsStore.getState().apiBaseUrl).toBe(A);
  expect(api.baseURL).toBe(A);
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockResolvedValue(config("second"));
  await useSettingsStore.getState().saveSettings();
  expect(api.baseURL).toBe(B);
  expect(useSettingsStore.getState().apiBaseUrl).toBe(B);
  expect(useSettingsStore.getState().serverConfig?.SiteName).toBe("second");
  expect(storageConfig.scope).toBe(B + ":anonymous");
});
test("configuration requests are single-flight and old-server completion cannot overwrite new configuration", async () => {
  (SettingsManager.get as jest.Mock).mockResolvedValue(mockSettings(B));
  let release!: (value: any) => void;
  const fetch = jest.spyOn(api,"getServerConfig").mockImplementation(() =>
    api.baseURL === B ? new Promise(resolve => { release = resolve; }) : Promise.resolve(config("first")));
  const one = useSettingsStore.getState().fetchServerConfig();
  const two = useSettingsStore.getState().fetchServerConfig();
  expect(one).toBe(two);
  useSettingsStore.getState().setApiBaseUrl(A);
  await useSettingsStore.getState().saveSettings();
  release(config("old second"));
  await Promise.all([one,two]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(useSettingsStore.getState().serverConfig?.SiteName).toBe("first");
  expect(useSettingsStore.getState().isLoadingServerConfig).toBe(false);
});

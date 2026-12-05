import { API } from "../api";
import { NativeModules } from "react-native";
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true, default: { setItem: jest.fn(), getItem: jest.fn() }
}));
const originalFetch = global.fetch;
const response = (body: any, status = 200, cookie?: string) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (name: string) => name.toLowerCase() === "set-cookie" ? cookie || null : null },
  json: async () => body,
}) as Response;
const item = (id: string, source: string) => ({
  id, source, title: "Test", poster: "", episodes: [], year: "2024", source_name: source
});
// A missing mock must never escape to a real network destination.
beforeEach(() => {
  global.fetch = jest.fn(async () => { throw new Error("UNMOCKED_TEST_NETWORK"); }) as typeof fetch;
});
afterEach(() => { global.fetch = originalFetch; jest.clearAllMocks(); });
test("walks source cursors and per-source pages, preserving stable IDs and emitting progressive results", async () => {
  const api = new API("https://tv.example.org/orion");
  const progress: number[] = [];
  const fetcher = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/one")) {
      expect(url.searchParams.get("resourceId")).toBe("a");
      expect(url.searchParams.get("page")).toBe("2");
      return response({ results: [item("2", "a")], nextPage: null, truncated: false });
    }
    if (url.searchParams.get("cursor") === "0")
      return response({ results: [item("1", "a")], pendingPages: [{ source: "a", page: 2 }], nextCursor: "s:a", partial: false });
    expect(url.searchParams.get("cursor")).toBe("s:a");
    return response({ results: [item("1", "b")], pendingPages: [], nextCursor: null, partial: false });
  });
  global.fetch = fetcher as typeof fetch;
  const result = await api.searchVideos("Test", undefined, items => progress.push(items.length));
  expect(result.results.map(r => [r.source,r.id])).toEqual([["a","1"],["b","1"],["a","2"]]);
  expect(result.partial).toBe(false);
  expect(progress).toEqual([1,2,3]);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
test("failed continuation is partial, not an empty success", async () => {
  const api = new API("https://tv.example.org/orion");
  global.fetch = jest.fn(async (input: RequestInfo | URL) =>
    String(input).includes("/one?") ? response({},502) :
    response({ results:[item("1","a")], pendingPages:[{source:"a",page:2}], nextCursor:null })
  ) as typeof fetch;
  const result = await api.searchVideos("Test");
  expect(result.results).toHaveLength(1);
  expect(result.partial).toBe(true);
});
test("session cookie stays on the configured host and is cleared on URL change", async () => {
  const api = new API("https://tv.example.org/orion");
  global.fetch = jest.fn(async () => response({ok:true},200,"__Host-lt_session=abc.def; Path=/; Secure; HttpOnly")) as typeof fetch;
  await api.login(undefined,"test-only");
  expect(api.getPlaybackHeaders("https://tv.example.org/orion/api/play?id=1")).toEqual({"User-Agent":"OrionTV/1.3.14",Cookie:"__Host-lt_session=abc.def"});
  expect(api.getPlaybackHeaders("https://elsewhere.example.org/orion/api/play")).toBeUndefined();
  api.setBaseUrl("https://elsewhere.example.org/orion");
  expect(api.getPlaybackHeaders("https://elsewhere.example.org/orion/api/play")).toEqual({"User-Agent":"OrionTV/1.3.14"});
});

test("cold session validation does not require an iOS-only cookie module", async () => {
  const api = new API("https://tv.example.org/orion");
  global.fetch = jest.fn(async () => response({ok:true,role:"viewer"})) as typeof fetch;
  await expect(api.getSession()).resolves.toEqual({ok:true,role:"viewer"});
});

test("failed later source cursor preserves results and completes queued pages", async () => {
  const api = new API("https://tv.example.org/orion");
  const fetcher = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/one"))
      return response({ results: [item("2", "a")], nextPage: null, truncated: false });
    if (url.searchParams.get("cursor") === "0")
      return response({ results: [item("1", "a")], pendingPages: [{ source: "a", page: 2 }], nextCursor: "s:a" });
    return response({}, 502);
  });
  global.fetch = fetcher as typeof fetch;
  const result = await api.searchVideos("Test");
  expect(result.results.map(r => r.id)).toEqual(["1", "2"]);
  expect(result.partial).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
test("initial source cursor failure remains an error", async () => {
  const api = new API("https://tv.example.org/orion");
  global.fetch = jest.fn(async () => response({}, 502)) as typeof fetch;
  await expect(api.searchVideos("Test")).rejects.toThrow("502");
});

test("LibreTV requests carry the application identity and same-origin header", async () => {
  const api = new API("https://tv.example.org/orion");
  const fetcher = jest.fn(async (_input: RequestInfo | URL, options?: RequestInit) => {
    const headers = new Headers(options?.headers);
    expect(headers.get("User-Agent")).toBe("OrionTV/1.3.14");
    expect(headers.get("Origin")).toBe("https://tv.example.org");
    return response({ ok: true });
  });
  global.fetch = fetcher as typeof fetch;
  await api.getServerConfig();
  await api.login(undefined, "test-only");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
test("LibreTV login distinguishes security rejection, invalid password and rate limit", async () => {
  const api = new API("https://tv.example.org/orion");
  for (const [status, code, message] of [
    [403, "origin_denied", "HTTP 403"],
    [401, "invalid_password", "密码错误"],
    [401, "login_required", "登录请求未获授权"],
    [429, "too_many_attempts", "HTTP 429"],
    [503, "auth_not_configured", "HTTP 503"]
  ] as const) {
    global.fetch = jest.fn(async () => response({ error: code }, status)) as typeof fetch;
    await expect(api.login(undefined, "test-only")).rejects.toThrow(message);
  }
});

test("a stalled login request times out and can be retried", async () => {
  jest.useFakeTimers();
  try {
    const api = new API("https://tv.example.org/orion");
    let signal: AbortSignal | null | undefined;
    global.fetch = jest.fn((_input: RequestInfo | URL, options?: RequestInit) => {
      signal = options?.signal;
      return new Promise<Response>(() => {});
    }) as typeof fetch;
    const result = expect(api.login(undefined, "test-only")).rejects.toThrow("认证请求超时");
    jest.advanceTimersByTime(15000);
    await result;
    expect(signal?.aborted).toBe(true);
    global.fetch = jest.fn(async () => response({ok:true}, 200, "__Host-lt_session=abc.def; Path=/; Secure; HttpOnly")) as typeof fetch;
    await expect(api.login(undefined, "test-only")).resolves.toEqual({ok:true});
  } finally {
    jest.useRealTimers();
  }
});

test("a pre-login 401 cannot invalidate the newly authenticated session", async () => {
  const api = new API("https://tv.example.org/orion");
  let release!: (r: Response) => void;
  const restore = jest.fn(async () => false);
  api.setSessionRestorer(restore);
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/api/login"))
      return response({ok:true}, 200, "__Host-lt_session=abc.def; Path=/; Secure; HttpOnly");
    return new Promise<Response>(resolve => { release = resolve; });
  }) as typeof fetch;
  const stale = expect(api.getFavorites()).rejects.toThrow("STALE_AUTH_REQUEST");
  await api.login(undefined, "test-only");
  release(response({error:"login_required"},401));
  await stale;
  expect(restore).not.toHaveBeenCalled();
  expect(api.getPlaybackHeaders("https://tv.example.org/orion/api/play")?.Cookie).toBe("__Host-lt_session=abc.def");
});

jest.mock("../../stores/settingsStore", () => ({
  useSettingsStore: { getState: () => ({
    apiBaseUrl: "https://state.example.org/orion",
    serverConfig: { StorageType: "localstorage", AuthRequired: true, ApiVersion: "libretv-orion-v1",
      Categories: { tv: ["热门","国产剧","纪录片"], movie: ["热门","豆瓣高分"] } }
  }) },
  getServerConfigPromise: () => null
}));
jest.mock("../storage", () => ({
  LoginCredentialsManager: { get: jest.fn(), clear: jest.fn(), save: jest.fn() },
  PlayRecordManager: { getAll: jest.fn(async () => ({})) }
}));
jest.mock("../../utils/Logger", () => ({
  __esModule: true, default: { withTag: () => ({ error: jest.fn(), warn: jest.fn() }) }
}));
jest.mock("react-native-toast-message", () => ({
  __esModule: true, default: { show: jest.fn() }
}));
test("manual login owns the session state; late checks cannot reopen the prompt", async () => {
  const { api } = require("../api") as typeof import("../api");
  const auth = require("../../stores/authStore").default as typeof import("../../stores/authStore").default;
  api.setBaseUrl("https://state.example.org/orion");
  auth.setState({ isLoggedIn: false, isLoginModalVisible: true });
  let release!: (r: Response) => void;
  let count = 0;
  let started!: () => void;
  const requestStarted = new Promise<void>(resolve => { started = resolve; });
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/api/login"))
      return response({ok:true}, 200, "__Host-lt_session=abc.def; Path=/; Secure; HttpOnly");
    count++;
    if (count === 1) return new Promise<Response>(resolve => { release = resolve; started(); });
    return response({ok:true,role:"viewer"});
  }) as typeof fetch;
  const stale = auth.getState().checkLoginStatus(api.baseURL);
  await requestStarted;
  await auth.getState().loginLibreTV("test-only", () => {});
  release(response({error:"login_required"},401));
  await stale;
  expect(auth.getState().isLoggedIn).toBe(true);
  expect(auth.getState().isLoginModalVisible).toBe(false);
  await auth.getState().checkLoginStatus(api.baseURL);
  expect(count).toBe(2);
});
test("home refresh preserves selected category identity and avoids protected loads before login", async () => {
  const { api } = require("../api") as typeof import("../api");
  const auth = require("../../stores/authStore").default as typeof import("../../stores/authStore").default;
  const home = require("../../stores/homeStore").default as typeof import("../../stores/homeStore").default;
  api.setBaseUrl("https://state.example.org/orion");
  const originalCheck = auth.getState().checkLoginStatus;
  const originalLoad = home.getState().loadMoreData;
  const load = jest.fn(async () => {});
  auth.setState({ checkLoginStatus: async () => {}, isLoggedIn: false });
  home.setState({ loadMoreData: load, selectedCategory: { title:"热门剧集", type:"tv", tag:"热门" } });
  try {
    await home.getState().fetchInitialData();
    expect(load).not.toHaveBeenCalled();
    auth.setState({ isLoggedIn:true });
    await home.getState().fetchInitialData();
    const selected = home.getState().selectedCategory;
    await home.getState().fetchInitialData();
    expect(home.getState().selectedCategory).toBe(selected);
    expect(load).toHaveBeenCalledTimes(2);
  } finally {
    auth.setState({ checkLoginStatus: originalCheck });
    home.setState({ loadMoreData: originalLoad });
  }
});

test("tvOS native transport explicitly forwards the issued cookie to session and protected API", async () => {
  const oldBridge = NativeModules.OrionSessionCookies;
  const requests = jest.fn(async (_base: string, path: string, _method: string, _body: string, cookie: string) => {
    if (path === "/api/login") {
      expect(cookie).toBe("");
      return {status:200,body:JSON.stringify({ok:true,role:"viewer"}),sessionCookie:"__Host-lt_session=abc.def"};
    }
    expect(cookie).toBe("__Host-lt_session=abc.def");
    return {status:200,body:JSON.stringify({ok:true,role:"viewer"}),sessionCookie:""};
  });
  const write = jest.fn(async () => true);
  NativeModules.OrionSessionCookies = {requestJSON:requests,writeSessionCookie:write};
  try {
    const api = new API("https://native.example.org/orion");
    global.fetch = jest.fn() as typeof fetch;
    await api.login(undefined,"test-only");
    await expect(api.getSession()).resolves.toEqual({ok:true,role:"viewer"});
    await api.getFavorites();
    expect(requests).toHaveBeenCalledTimes(3);
    expect(write).toHaveBeenCalledWith("https://native.example.org/orion","__Host-lt_session=abc.def");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(api.getPlaybackHeaders("https://unrelated.example.org/orion/api/play")).toBeUndefined();
    api.setBaseUrl("https://other.example.org/orion");
    expect(api.getPlaybackHeaders("https://other.example.org/orion/api/play")?.Cookie).toBeUndefined();
  } finally { NativeModules.OrionSessionCookies = oldBridge; }
});
test("tvOS login reports absent cookie before attempting a protected session request", async () => {
  const oldBridge = NativeModules.OrionSessionCookies;
  const requestJSON = jest.fn(async () => ({status:200,body:JSON.stringify({ok:true,role:"viewer"}),sessionCookie:""}));
  NativeModules.OrionSessionCookies = {requestJSON};
  try {
    const api = new API("https://native.example.org/orion");
    await expect(api.login(undefined,"test-only")).rejects.toThrow("未收到有效会话 Cookie");
    expect(requestJSON).toHaveBeenCalledTimes(1);
  } finally { NativeModules.OrionSessionCookies = oldBridge; }
});

test("business 401 does not erase a still-valid authoritative session", async () => {
  const api = new API("https://tv.example.org/orion");
  const restore = jest.fn(async () => false);
  api.setSessionRestorer(restore);
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/api/login")) return response({ok:true}, 200, "__Host-lt_session=abc.def; Path=/; Secure; HttpOnly");
    if (String(input).endsWith("/api/session")) return response({ok:true,role:"viewer"});
    return response({error:"login_required"},401);
  }) as typeof fetch;
  await api.login(undefined,"test-only");
  await expect(api.getFavorites()).rejects.toThrow("会话仍有效");
  expect(api.getSessionDiagnostics().hasCookie).toBe(true);
  expect(restore).not.toHaveBeenCalled();
});
test("concurrent cold session checks share one cookie read and one native request", async () => {
  const oldBridge = NativeModules.OrionSessionCookies;
  let release!: (value: string) => void;
  let announceRead!: () => void;
  const readStarted = new Promise<void>(resolve => { announceRead = resolve; });
  const read = jest.fn(() => new Promise<string>(resolve => {
    release = resolve;
    announceRead();
  }));
  const requestJSON = jest.fn(async (_base: string, path: string, _method: string, _body: string, cookie: string) => {
    expect(path).toBe("/api/session");
    expect(cookie).toBe("__Host-lt_session=abc.def");
    return {status:200,body:JSON.stringify({ok:true,role:"viewer"}),sessionCookie:""};
  });
  NativeModules.OrionSessionCookies = {requestJSON,readSessionCookie:read};
  try {
    const api = new API("https://native.example.org/orion");
    const one = api.getSession();
    const two = api.getSession();
    await readStarted;
    release("abc.def");
    await Promise.all([one,two]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(requestJSON).toHaveBeenCalledTimes(1);
    expect(api.getSessionDiagnostics().hasCookie).toBe(true);
  } finally { NativeModules.OrionSessionCookies = oldBridge; }
});
test("cookie storage failure is observable and does not invalidate verified in-memory session", async () => {
  const oldBridge = NativeModules.OrionSessionCookies;
  const requestJSON = jest.fn(async (_base: string, path: string) => ({
    status:200,body:JSON.stringify({ok:true,role:"viewer"}),sessionCookie:path === "/api/login" ? "__Host-lt_session=abc.def" : ""
  }));
  NativeModules.OrionSessionCookies = {requestJSON,writeSessionCookie:jest.fn(async () => false)};
  try {
    const api = new API("https://native.example.org/orion");
    await api.login(undefined,"test-only");
    await api.getSession();
    expect(api.getSessionDiagnostics()).toEqual({hasCookie:true,persistence:"failed",transport:"native"});
  } finally { NativeModules.OrionSessionCookies = oldBridge; }
});
test("poster and HLS request headers are limited to the exact configured origin and approved paths", async () => {
  const api = new API("https://tv.example.org/orion");
  global.fetch = jest.fn(async () => response({ok:true},200,"__Host-lt_session=abc.def; Path=/; Secure; HttpOnly")) as typeof fetch;
  await api.login(undefined,"test-only");
  expect(api.getImageSource("https://img1.doubanio.com/a.jpg").headers?.Cookie).toBe("__Host-lt_session=abc.def");
  expect(api.getImageSource("https://elsewhere.example.org/a.jpg").headers).toBeUndefined();
  expect(api.getPlaybackHeaders("https://tv.example.org/media-proxy?ticket=test")?.Cookie).toBe("__Host-lt_session=abc.def");
  expect(api.getPlaybackHeaders("https://elsewhere.example.org/media-proxy?ticket=test")).toBeUndefined();
  expect(api.getPlaybackHeaders("https://tv.example.org/unrelated")).toBeUndefined();
});

test("catalog negotiates stable paging only at start or with a pinned provider",async()=>{
 const client=new API("https://tv.example.org/orion");
 const urls:URL[]=[];
 global.fetch=jest.fn(async(input:RequestInfo|URL)=>{urls.push(new URL(String(input)));return response({list:[],hasMore:false});}) as typeof fetch;
 await client.getDoubanData("tv","纪录片",24,0,undefined,{});
 await client.getDoubanData("tv","纪录片",24,8,undefined,{});
 await client.getDoubanData("tv","纪录片",24,8,undefined,{provider:"legacy"});
 expect(urls[0].searchParams.get("pagination")).toBe("2");
 expect(urls[1].searchParams.has("pagination")).toBe(false);
 expect(urls[2].searchParams.get("provider")).toBe("legacy");
 expect(urls[2].searchParams.get("pagination")).toBe("2");
});

test("native JSON abort reaches native request token",async()=>{
 const previous=NativeModules.OrionSessionCookies;
 const cancelJSON=jest.fn();
 const requestJSONCancelable=jest.fn((..._args:string[])=>new Promise(()=>{}));
 NativeModules.OrionSessionCookies={requestJSON:jest.fn(),requestJSONCancelable,cancelJSON};
 try{
  const client=new API("https://tv.example.org/orion");
  const c=new AbortController();
  const result=client.getDoubanData("movie","热门",16,0,c.signal);
  c.abort();
  await expect(result).rejects.toThrow("REQUEST_CANCELLED");
  expect(cancelJSON).toHaveBeenCalledWith(requestJSONCancelable.mock.calls[0]?.[5]);
 }finally{NativeModules.OrionSessionCookies=previous;}
});

test("only complete search snapshots are reused within the same auth epoch",async()=>{
 const client=new API("https://tv.example.org/orion");
 global.fetch=jest.fn(async()=>response({results:[item("1","a")],pendingPages:[],nextCursor:null,partial:false})) as typeof fetch;
 await client.searchVideos("Test");
 const cached=client.readSearchSnapshot("Test");
 expect(cached?.map(x=>x.id)).toEqual(["1"]);
 cached![0].title="mutated";
 expect(client.readSearchSnapshot("Test")?.[0].title).toBe("Test");
 client.setBaseUrl("https://other.example.org/orion");
 expect(client.readSearchSnapshot("Test")).toBeUndefined();
 global.fetch=jest.fn(async()=>response({results:[item("2","a")],pendingPages:[],nextCursor:null,partial:true})) as typeof fetch;
 await client.searchVideos("Test");
 expect(client.readSearchSnapshot("Test")).toBeUndefined();
});

test("a newer incomplete search invalidates an earlier complete snapshot",async()=>{
 const client=new API("https://tv.example.org/orion");
 global.fetch=jest.fn(async()=>response({results:[item("1","a")],pendingPages:[],nextCursor:null,partial:false})) as typeof fetch;
 await client.searchVideos("Test");
 expect(client.readSearchSnapshot("Test")).toBeDefined();
 global.fetch=jest.fn(async()=>response({results:[item("2","a")],pendingPages:[],nextCursor:null,partial:true})) as typeof fetch;
 await client.searchVideos("Test");
 expect(client.readSearchSnapshot("Test")).toBeUndefined();
});

test("fast source pages publish and refill while another page remains pending",async()=>{
 const client=new API("https://tv.example.org/orion");
 let releaseSlow!:()=>void,releaseFast!:()=>void;
 const slow=new Promise<void>(resolve=>{releaseSlow=resolve;});
 const fast=new Promise<void>(resolve=>{releaseFast=resolve;});
 let sawFast!:()=>void;const published=new Promise<void>(resolve=>{sawFast=resolve;});
 let sawRefill!:()=>void;const refill=new Promise<void>(resolve=>{sawRefill=resolve;});
 const fetchMock=jest.fn(async(input:any)=>{
  const url=new URL(String(input));
  if(!url.pathname.endsWith("/one"))return response({results:[item("1","seed")],nextCursor:null,pendingPages:[{source:"slow",page:2},{source:"fast",page:2},{source:"other",page:2},{source:"refill",page:2}]});
  const source=url.searchParams.get("resourceId")!;
  if(source==="slow")await slow;if(source==="fast")await fast;
  if(source==="refill")sawRefill();
  return response({results:[item("2",source)],nextPage:null});
 });
 global.fetch=fetchMock as typeof fetch;
 const work=client.searchVideos("Test",undefined,items=>{if(items.some(x=>x.source==="fast"))sawFast();});
 releaseFast();
 await published;await refill;
 expect(fetchMock).toHaveBeenCalledTimes(5);
 releaseSlow();
 expect((await work).results).toHaveLength(5);
});

test("401 auto-restore retry rejects with STALE_AUTH_REQUEST if logout occurs during retry", async () => {
  const client = new API("mock-legacy-epoch-server");
  let favoritesAttempt = 0;
  let releaseRetry!: (r: Response) => void;
  let retryInFlight!: () => void;
  const retryStarted = new Promise<void>((resolve) => {
    retryInFlight = resolve;
  });

  client.setSessionRestorer(async () => {
    await client.login("acct-1", "tok-1");
    return true;
  });

  jest.spyOn(client as any, "send").mockImplementation(async (...args: unknown[]) => {
    const path = String(args[1]);
    if (path === "/api/login" || path === "/api/logout") {
      return response({ ok: true }, 200);
    }
    if (path === "/api/favorites") {
      favoritesAttempt++;
      if (favoritesAttempt === 1) {
        return response({ error: "unauthorized" }, 401);
      }
      retryInFlight();
      return new Promise<Response>((resolve) => {
        releaseRetry = resolve;
      });
    }
    throw new Error("UNEXPECTED_PATH:" + path);
  });

  const pendingFavorites = expect(client.getFavorites()).rejects.toThrow("STALE_AUTH_REQUEST");
  await retryStarted;
  await client.logout();
  releaseRetry(response({ staleItem: { title: "ShouldNotLeak" } }, 200));
  await pendingFavorites;
});

test("401 auto-restore retry isolates authEpoch when same-server re-login occurs during retry", async () => {
  const AsyncStorageMock = require("@react-native-async-storage/async-storage").default;
  AsyncStorageMock.removeItem = jest.fn(async () => {});
  const client = new API("mock-legacy-relogin-server");

  let phase1Calls = 0;
  client.setSessionRestorer(async () => {
    await client.login("acct-1", "tok-1");
    return true;
  });
  const sendSpy = jest.spyOn(client as any, "send").mockImplementation(async (...args: unknown[]) => {
    const path = String(args[1]);
    if (path === "/api/login") return response({ ok: true }, 200);
    if (path === "/api/favorites") {
      phase1Calls++;
      return phase1Calls === 1
        ? response({ error: "expired" }, 401)
        : response({ okFav: { title: "RestoredData" } }, 200);
    }
    throw new Error("UNEXPECTED_PATH:" + path);
  });
  await expect(client.getFavorites()).resolves.toEqual({ okFav: { title: "RestoredData" } });

  let phase2Calls = 0;
  let releaseStaleRetry!: (r: Response) => void;
  let retryStartedResolve!: () => void;
  const retryStarted = new Promise<void>((resolve) => {
    retryStartedResolve = resolve;
  });

  sendSpy.mockImplementation(async (...args: unknown[]) => {
    const path = String(args[1]);
    if (path === "/api/login") return response({ ok: true }, 200);
    if (path === "/api/favorites") {
      phase2Calls++;
      if (phase2Calls === 1) return response({ error: "expired" }, 401);
      retryStartedResolve();
      return new Promise<Response>((resolve) => {
        releaseStaleRetry = resolve;
      });
    }
    throw new Error("UNEXPECTED_PATH:" + path);
  });

  const staleRetry = expect(client.getFavorites()).rejects.toThrow("STALE_AUTH_REQUEST");
  await retryStarted;

  await client.login("acct-2", "tok-2");
  AsyncStorageMock.removeItem.mockClear();

  releaseStaleRetry(response({ error: "old_session_revoked" }, 401));
  await staleRetry;
  expect(AsyncStorageMock.removeItem).not.toHaveBeenCalled();
});

import { API } from "../api";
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

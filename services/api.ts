import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules } from "react-native";
import { sameMediaTitle } from "@/utils/tvMediaIdentity";
import { decodeMediaArtwork, type MediaArtwork } from "@/utils/tvArtworkContract";
export type { MediaArtwork, MediaCast } from "@/utils/tvArtworkContract";

// region: --- Interface Definitions ---
export interface DoubanItem {
  id?: string;
  mediaType?: "movie"|"tv";
  year?: string;
  title: string;
  poster: string;
  rate?: string;
}

export interface DoubanDetail {
  id:string; title:string; year?:string; rating?:string; ratingCount?:number;
  synopsis?:string; directors?:string[]; actors?:string[]; genres?:string[];
}
export interface DoubanResponse {
  code: number;
  message: string;
  list: DoubanItem[];
  hasMore?: boolean;
  nextStart?: number;
  pagination?: number;
  provider?: "mobile"|"legacy";
  endReason?: "empty"|"limit";
}

export interface VideoDetail {
  id: string;
  title: string;
  poster: string;
  source: string;
  source_name: string;
  desc?: string;
  type?: string;
  type_name?: string;
  directEpisodes?: (string|null)[];
  year?: string;
  area?: string;
  director?: string;
  actor?: string;
  remarks?: string;
}

export interface SearchResult {
  id: number | string;
  title: string;
  poster: string;
  episodes: string[];
  directEpisodes?: (string|null)[];
  source: string;
  source_name: string;
  class?: string;
  year: string;
  desc?: string;
  type_name?: string;
}

export interface Favorite {
  cover: string;
  title: string;
  source_name: string;
  total_episodes: number;
  search_title: string;
  year: string;
  mediaType?: "movie" | "tv";
  doubanId?: string;
  save_time?: number;
}

export interface PlayRecord {
  title: string;
  source_name: string;
  cover: string;
  index: number;
  total_episodes: number;
  play_time: number;
  total_time: number;
  save_time: number;
  year: string;
}

export interface ApiSite {
  key: string;
  api: string;
  name: string;
  detail?: string;
}

export interface ServerConfig {
  SiteName: string;
  StorageType: "localstorage" | "redis" | string;
  AuthRequired?: boolean;
  AuthMode?: "password";
  ApiVersion?: string;
  Categories?: { movie: string[]; tv: string[] };
  Capabilities?: {doubanDetail?:boolean;directEpisodes?:boolean;mediaArtwork?:boolean};
}

export const ORION_APP_VERSION = "1.3.14";
export const ORION_USER_AGENT = `OrionTV/${ORION_APP_VERSION}`;

let nativeRequestSequence=0;
export class API {
  public baseURL: string = "";

  // 会话恢复回调（由 authStore 注册），401 时自动重登并重试一次
  private sessionRestorer: (() => Promise<boolean>) | null = null;

  constructor(baseURL?: string) {
    if (baseURL) {
      this.baseURL = baseURL;
    }
  }

  private nativeCookie = "";
  private cookieLoaded = false;
  private cookieLookup: { epoch: number; promise: Promise<void> } | null = null;
  private sessionProbe: { epoch: number; promise: Promise<{ ok: boolean; role: string }> } | null = null;
  private persistenceQueue: Promise<void> = Promise.resolve();
  private persistedCookie = "";
  private persistenceStatus: "unknown" | "saved" | "failed" | "cleared" = "unknown";
  private notifiedEpoch = -1;
  private get nativeTransport() { return this.isLibreTV ? NativeModules.OrionSessionCookies : undefined; }
  private authEpoch = 0;
  private _lastLoginEpoch = 0;
  public get lastLoginEpoch() { return this._lastLoginEpoch; }
  public get sessionScopeKey(){return JSON.stringify([this.baseURL,this.authEpoch]);}
  private searchSnapshots=new Map<string,{at:number;results:SearchResult[]}>();
  private searchGeneration=0;
  private pendingNativeCancels=new Set<()=>void>();
  private cancelNativeRequests(){for(const cancel of this.pendingNativeCancels)cancel();this.pendingNativeCancels.clear();}
  public readSearchSnapshot(query:string):SearchResult[]|undefined{
    const key=JSON.stringify([this.sessionScopeKey,query.trim()]),hit=this.searchSnapshots.get(key);
    if(!hit||Date.now()-hit.at>=45000){this.searchSnapshots.delete(key);return;}
    return hit.results.map(x=>({...x,episodes:[...x.episodes],directEpisodes:x.directEpisodes?[...x.directEpisodes]:undefined}));
  }
  private readonly libreTVUserAgent = ORION_USER_AGENT;
  public get isLibreTV(): boolean {
    try { return new URL(this.baseURL).pathname.replace(/\/$/, "") === "/orion"; }
    catch { return false; }
  }

  public setBaseUrl(url: string) {
    if (this.baseURL !== url) {
      this.nativeCookie = ""; this.cookieLoaded = false; this.persistedCookie = "";
      this.persistenceStatus = "unknown"; this.authEpoch++;this.searchSnapshots.clear();this.cancelNativeRequests();
    }
    this.baseURL = url;
  }

  private async refreshNativeCookie(): Promise<void> {
    const base = this.baseURL, epoch = this.authEpoch;
    try {
      // The tvOS build exposes an explicit bridge to NSURLSession's cookie store.
      // Do not import the iOS-only cookie package: it throws on module evaluation
      // when its native module is absent (including tvOS).
      const bridge = NativeModules.OrionSessionCookies;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const value = bridge?.readSessionCookie ? await Promise.race([
        bridge.readSessionCookie(base),
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 2000); })
      ]).finally(() => { if (timer !== undefined) clearTimeout(timer); }) : null;
      if (this.baseURL === base && this.authEpoch === epoch && typeof value === "string" && /^[\w.-]+$/.test(value)) {
        this.nativeCookie = "__Host-lt_session=" + value;
        this.persistedCookie = this.nativeCookie;
        this.persistenceStatus = "saved";
      }
    } catch { /* Cookie jar behavior is verified by the session endpoint. */ }
  }

  // The in-memory credential is authoritative for requests. Persistent storage is a
  // verified backup only, and all writes are ordered with login/logout.
  private persist(base: string, cookie: string, epoch: number): Promise<void> {
    const bridge = this.nativeTransport;
    if (!bridge?.writeSessionCookie) return Promise.resolve();
    const task = async () => {
      try {
        const saved = await bridge.writeSessionCookie(base, cookie);
        if (this.baseURL === base && this.authEpoch === epoch) {
          this.persistenceStatus = saved === true ? (cookie ? "saved" : "cleared") : "failed";
          this.persistedCookie = saved === true ? cookie : "";
        }
      } catch {
        if (this.baseURL === base && this.authEpoch === epoch) this.persistenceStatus = "failed";
      }
    };
    this.persistenceQueue = this.persistenceQueue.then(task, task);
    return this.waitForPersistence(base, epoch);
  }

  private async waitForPersistence(base: string, epoch: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.persistenceQueue, new Promise<void>(resolve => {
        timer = setTimeout(() => {
          if (this.baseURL === base && this.authEpoch === epoch) this.persistenceStatus = "failed";
          resolve();
        }, 2000);
      })]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }

  public getSessionDiagnostics() {
    return { hasCookie: Boolean(this.nativeCookie), persistence: this.persistenceStatus,
      transport: this.nativeTransport?.requestJSON ? "native" : "fetch" };
  }

  private async ensureCookieLoaded(): Promise<void> {
    if (this.cookieLoaded || !this.nativeTransport?.requestJSON) return;
    const base = this.baseURL, epoch = this.authEpoch;
    if (this.cookieLookup?.epoch === epoch) return this.cookieLookup.promise;
    const promise = (async () => {
      await this.waitForPersistence(base, epoch);
      if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
      await this.refreshNativeCookie();
      if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
      this.cookieLoaded = true;
    })();
    this.cookieLookup = { epoch, promise };
    try { await promise; } finally { if (this.cookieLookup?.promise === promise) this.cookieLookup = null; }
  }

  private invalidateSession(base: string, epoch: number): boolean {
    if (base !== this.baseURL || epoch !== this.authEpoch) return false;
    this.nativeCookie = "";
    this.cookieLoaded = true;
    this.persistedCookie = "";
    this.searchSnapshots.clear();this.cancelNativeRequests();const nextEpoch = ++this.authEpoch;
    void this.persist(base, "", nextEpoch);
    return true;
  }

  private scopedResourceHeaders(url: string, paths: string[]): Record<string, string> | undefined {
    if (!this.isLibreTV) return undefined;
    try {
      const target = new URL(url), base = new URL(this.baseURL);
      if (target.origin === base.origin && target.protocol === "https:" &&
          !target.username && !target.password && paths.includes(target.pathname)) {
        const headers: Record<string, string> = { "User-Agent": this.libreTVUserAgent };
        if (this.nativeCookie) headers.Cookie = this.nativeCookie;
        return headers;
      }
    } catch { /* Never attach credentials to an unrelated destination. */ }
    return undefined;
  }

  public getPlaybackHeaders(url: string): Record<string, string> | undefined {
    return this.scopedResourceHeaders(url, ["/orion/api/play", "/media-proxy"]);
  }

  public getImageSource(imageUrl: string): { uri: string; headers?: Record<string, string> } {
    const uri = this.getImageProxyUrl(imageUrl);
    const headers = this.scopedResourceHeaders(uri, ["/orion/api/image-proxy"]);
    return headers ? { uri, headers } : { uri };
  }

  public async getSession(): Promise<{ ok: boolean; role: string }> {
    const base = this.baseURL, epoch = this.authEpoch;
    if (this.sessionProbe?.epoch === epoch) return this.sessionProbe.promise;
    const promise = (async () => {
      await this.ensureCookieLoaded();
      if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
      const result = await this._fetch("/api/session");
      const session = await result.json();
      if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
      if (this.nativeTransport?.requestJSON) {
        if (session.ok && this.nativeCookie && ["admin", "viewer"].includes(session.role) &&
            this.persistedCookie !== this.nativeCookie)
          await this.persist(base, this.nativeCookie, epoch);
      } else {
        await this.refreshNativeCookie();
      }
      if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
      return session;
    })();
    this.sessionProbe = { epoch, promise };
    try { return await promise; }
    finally { if (this.sessionProbe?.promise === promise) this.sessionProbe = null; }
  }

  private async send(base: string, path: string, options: RequestInit): Promise<Response> {
    if (this.baseURL !== base) throw new Error("SERVER_CHANGED");
    const bridge = this.nativeTransport;
    if (!bridge?.requestJSON) return fetch(base + path, options);
    const signal = options.signal;
    if (signal?.aborted) throw new Error("REQUEST_CANCELLED");
    const cookie = path === "/api/login" || path === "/api/server-config" ? "" : this.nativeCookie;
    const token="api-"+(++nativeRequestSequence);
    const cancellable=typeof bridge.requestJSONCancelable==="function"&&typeof bridge.cancelJSON==="function";
    const args:[string,string,string,string,string]=[base,path,options.method||"GET",typeof options.body==="string"?options.body:"",cookie];
    const pending = cancellable?bridge.requestJSONCancelable(...args,token):bridge.requestJSON(...args);
    const abort = () => {};
    let onAbort = abort;
    try {
      const raw = await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          onAbort = () => {if(cancellable)try{bridge.cancelJSON(token);}catch{} reject(new Error("REQUEST_CANCELLED"));};
          this.pendingNativeCancels.add(onAbort);
          signal?.addEventListener("abort", onAbort,{once:true});
          if(signal?.aborted)onAbort();
        }),
      ]);
      if (signal?.aborted) throw new Error("REQUEST_CANCELLED");
      if (!Number.isInteger(raw?.status) || typeof raw?.body !== "string") throw new Error("INVALID_NATIVE_RESPONSE");
      return {
        status: raw.status,
        ok: raw.status >= 200 && raw.status < 300,
        headers: { get: (name: string) => name.toLowerCase() === "set-cookie" ? raw.sessionCookie || null : null },
        json: async () => JSON.parse(raw.body),
      } as Response;
    } finally { this.pendingNativeCancels.delete(onAbort);signal?.removeEventListener("abort", onAbort); }
  }

  public setSessionRestorer(restorer: (() => Promise<boolean>) | null) {
    this.sessionRestorer = restorer;
  }

  private async _fetch(url: string, options: RequestInit = {}): Promise<Response> {
    if (!this.baseURL) {
      throw new Error("API_URL_NOT_SET");
    }

    const base = this.baseURL, epoch = this.authEpoch;
    if (this.isLibreTV) {
      const origin = new URL(base);
      if (origin.protocol !== "https:" || origin.username || origin.password)
        throw new Error("LIBRETV_HTTPS_REQUIRED");
      const headers = new Headers(options.headers);
      headers.set("Origin", origin.origin);
      headers.set("User-Agent", this.libreTVUserAgent);
      // Do not attach a previous session to a fresh login or to public configuration.
      if (this.nativeCookie && url !== "/api/login" && url !== "/api/server-config")
        headers.set("Cookie", this.nativeCookie);
      options = { ...options, credentials: "include", headers };
    } else if (options.credentials === undefined) {
      options = { ...options, credentials: "include" };
    }
    // Bound authentication requests, including stalled native network operations.
    const authRequest = this.isLibreTV && ["/api/login", "/api/session", "/api/server-config"].includes(url);
    const nativeRequest = this.isLibreTV && Boolean(this.nativeTransport?.requestJSON);
    let response: Response;
    if (authRequest || nativeRequest) {
      const timeoutMs = authRequest ? 15000 : 20000;
      const timeoutMessage = authRequest ? "认证请求超时（15 秒），请检查网络后重试" : "请求超时（20 秒），请检查网络后重试";
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cancel=()=>controller.abort();options.signal?.addEventListener("abort",cancel,{once:true});if(options.signal?.aborted)cancel();
      try {
        response = await Promise.race([
          this.send(base, url, { ...options, signal: controller.signal }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error(timeoutMessage));
              controller.abort();
            }, timeoutMs);
          })
        ]);
      } finally {
        options.signal?.removeEventListener("abort",cancel);
        if (timer !== undefined) clearTimeout(timer);
      }
    } else {
      response = await this.send(base, url, options);
    }
    if (base !== this.baseURL) throw new Error("SERVER_CHANGED");
    if (epoch !== this.authEpoch && url !== "/api/server-config") throw new Error("STALE_AUTH_REQUEST");

    if (response.status === 401) {
      if (this.isLibreTV) {
        if (url === "/api/login") {
          const body = await response.json().catch(() => null);
          throw new Error(body?.error === "invalid_password" ? "密码错误（HTTP 401）" : "登录请求未获授权（HTTP 401）");
        }
        if (url === "/api/session" || url === "/api/logout") {
          this.invalidateSession(base, epoch);
          throw new Error("UNAUTHORIZED");
        }
        // A business endpoint may deny access even while the session is valid.
        // Only an authoritative session 401 may invalidate credentials.
        try {
          await this.getSession();
        } catch (error) {
          if (base === this.baseURL && this.authEpoch === epoch + 1 &&
              error instanceof Error && error.message === "UNAUTHORIZED" && this.sessionRestorer && this.notifiedEpoch !== this.authEpoch) {
            this.notifiedEpoch = this.authEpoch;
            await this.sessionRestorer();
          }
          throw error;
        }
        throw new Error("HTTP 401: 业务接口拒绝访问，会话仍有效");
      }
      // Original Orion server compatibility: clear stale session hint and attempt guarded restore once.
      if (this.baseURL !== base) throw new Error("SERVER_CHANGED");
      if (this.authEpoch !== epoch) throw new Error("STALE_AUTH_REQUEST");
      await this.clearLegacySessionHint();
      if (this.baseURL !== base) throw new Error("SERVER_CHANGED");
      if (this.authEpoch !== epoch) throw new Error("STALE_AUTH_REQUEST");
      if (
        this.sessionRestorer &&
        !url.startsWith("/api/login") &&
        url !== "/api/session" &&
        url !== "/api/logout"
      ) {
        const epochBeforeRestore = this.authEpoch;
        const restored = await this.sessionRestorer();
        if (this.baseURL !== base) throw new Error("SERVER_CHANGED");
        if (
          this._lastLoginEpoch > epochBeforeRestore &&
          this.authEpoch !== this._lastLoginEpoch
        ) {
          throw new Error("STALE_AUTH_REQUEST");
        }
        const restoredEpoch = this.authEpoch;
        if (restored) {
          const retryResponse = await this.send(base, url, { ...options, credentials: "include" });
          if (this.baseURL !== base) throw new Error("SERVER_CHANGED");
          if (this.authEpoch !== restoredEpoch) throw new Error("STALE_AUTH_REQUEST");
          if (retryResponse.status === 401) {
            await this.clearLegacySessionHint();
            throw new Error("UNAUTHORIZED");
          }
          if (!retryResponse.ok) throw new Error(`HTTP error! status: ${retryResponse.status}`);
          const rawJson = retryResponse.json.bind(retryResponse);
          return new Proxy(retryResponse, {
            get: (target, prop, receiver) => {
              if (prop === "json") {
                return async () => {
                  const parsed = await rawJson();
                  if (this.baseURL !== base) throw new Error("SERVER_CHANGED");
                  if (this.authEpoch !== restoredEpoch) throw new Error("STALE_AUTH_REQUEST");
                  return parsed;
                };
              }
              const value = Reflect.get(target, prop, receiver);
              return typeof value === "function" ? value.bind(target) : value;
            },
          });
        }
      }
      throw new Error("UNAUTHORIZED");
    }

    if (!response.ok) {
      if (this.isLibreTV) {
        if (response.status === 403) throw new Error("服务器拒绝访问（HTTP 403），请检查安全规则或请求来源");
        if (response.status === 429) throw new Error("请求过于频繁（HTTP 429），请稍后再试");
        if (response.status === 503) throw new Error("服务器暂不可用（HTTP 503）");
      }
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    return response;
  }

  private async clearLegacySessionHint(): Promise<void> {
    const keychain = NativeModules?.OrionSessionCookies;
    try {
      if (typeof keychain?.deleteSecureItem === "function") {
        await keychain.deleteSecureItem("orion_sec_legacy_session");
      }
    } catch {
      // Ignore Keychain cleanup errors during 401 invalidation.
    }
    try {
      if (typeof AsyncStorage.removeItem === "function") {
        await AsyncStorage.removeItem("mytv_legacy_session_state");
        await AsyncStorage.removeItem("authCookies");
      }
    } catch {
      // Ignore AsyncStorage cleanup errors during 401 invalidation.
    }
  }

  // Authoritative server-side session probe for non-LibreTV backends:
  // verifies that the current HTTP cookie jar is accepted by a protected endpoint on `this.baseURL`
  // without triggering auto-restore side effects, catching expired cookies and server restarts.
  async verifyLegacySession(storageType?: string): Promise<boolean> {
    if (!this.baseURL) return false;
    if (this.isLibreTV) {
      const session = await this.getSession();
      return Boolean(session.ok && ["admin", "viewer"].includes(session.role));
    }
    const base = this.baseURL,
      epoch = this.authEpoch;
    const probePath =
      storageType && storageType !== "localstorage" ? "/api/searchhistory" : "/api/search/resources";
    const response = await this.send(base, probePath, {
      method: "GET",
      credentials: "include",
    });
    if (base !== this.baseURL) throw new Error("SERVER_CHANGED");
    if (epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
    if (response.status === 401 || response.status === 403) {
      await this.clearLegacySessionHint();
      return false;
    }
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return true;
  }

  async login(username?: string | undefined, password?: string): Promise<{ ok: boolean }> {
    this.authEpoch++;
    this._lastLoginEpoch = this.authEpoch;
    this.searchSnapshots.clear();
    this.cancelNativeRequests();
    if (this.isLibreTV) {
      this.nativeCookie = "";
      this.cookieLoaded = true;
      this.persistedCookie = "";
    }
    const base = this.baseURL, epoch = this.authEpoch;
    const response = await this._fetch("/api/login", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    const cookies = response.headers.get("Set-Cookie");
    const body = await response.json();
    if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");

    if (this.isLibreTV) {
      const match = cookies?.match(/(?:^|,\s*)__Host-lt_session=([\w.-]+)/);
      this.nativeCookie = match ? "__Host-lt_session=" + match[1] : "";
      if (!this.nativeCookie && this.nativeTransport?.requestJSON) throw new Error("密码验证成功，但原生网络未收到有效会话 Cookie");
      if (!this.nativeCookie) await this.refreshNativeCookie();
      if (base !== this.baseURL || epoch !== this.authEpoch) throw new Error("STALE_AUTH_REQUEST");
    } else if (body?.ok) {
      // Record only a secret-free local session hint (never raw Set-Cookie values in AsyncStorage).
      const marker = JSON.stringify({ active: true, baseURL: base, updatedAt: Date.now() });
      const keychain = NativeModules?.OrionSessionCookies;
      try {
        if (typeof keychain?.writeSecureItem === "function") {
          const saved = await keychain.writeSecureItem("orion_sec_legacy_session", marker);
          if (saved && typeof AsyncStorage.removeItem === "function") {
            await AsyncStorage.removeItem("authCookies");
          }
        } else {
          await AsyncStorage.setItem("mytv_legacy_session_state", marker);
          if (typeof AsyncStorage.removeItem === "function") {
            await AsyncStorage.removeItem("authCookies");
          }
        }
      } catch {
        // Non-fatal: session validity is always verified against the server.
      }
    }

    return body;
  }

  async logout(): Promise<{ ok: boolean }> {
    const base = this.baseURL;
    this.authEpoch++;
    this.searchSnapshots.clear();
    this.cancelNativeRequests();
    const epoch = this.authEpoch;
    try {
      const response = await this._fetch("/api/logout", { method: "POST", credentials: "include" });
      return await response.json();
    } finally {
      if (base === this.baseURL && epoch === this.authEpoch) {
        if (this.isLibreTV) {
          this.invalidateSession(base, epoch);
          await this.waitForPersistence(base, this.authEpoch);
        }
        await this.clearLegacySessionHint();
      }
    }
  }

  async getServerConfig(): Promise<ServerConfig> {
    const response = await this._fetch("/api/server-config");
    return response.json();
  }

  async getFavorites(key?: string): Promise<Record<string, Favorite> | Favorite | null> {
    const url = key ? `/api/favorites?key=${encodeURIComponent(key)}` : "/api/favorites";
    const response = await this._fetch(url);
    return response.json();
  }

  async addFavorite(key: string, favorite: Omit<Favorite, "save_time">): Promise<{ success: boolean }> {
    const response = await this._fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, favorite }),
    });
    return response.json();
  }

  async deleteFavorite(key?: string): Promise<{ success: boolean }> {
    const url = key ? `/api/favorites?key=${encodeURIComponent(key)}` : "/api/favorites";
    const response = await this._fetch(url, { method: "DELETE" });
    return response.json();
  }

  async getPlayRecords(): Promise<Record<string, PlayRecord>> {
    const response = await this._fetch("/api/playrecords");
    return response.json();
  }

  async savePlayRecord(key: string, record: Omit<PlayRecord, "save_time">): Promise<{ success: boolean }> {
    const response = await this._fetch("/api/playrecords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, record }),
    });
    return response.json();
  }

  async deletePlayRecord(key?: string): Promise<{ success: boolean }> {
    const url = key ? `/api/playrecords?key=${encodeURIComponent(key)}` : "/api/playrecords";
    const response = await this._fetch(url, { method: "DELETE" });
    return response.json();
  }

  async getSearchHistory(): Promise<string[]> {
    const response = await this._fetch("/api/searchhistory");
    return response.json();
  }

  async addSearchHistory(keyword: string): Promise<string[]> {
    const response = await this._fetch("/api/searchhistory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyword }),
    });
    return response.json();
  }

  async deleteSearchHistory(keyword?: string): Promise<{ success: boolean }> {
    const url = keyword ? `/api/searchhistory?keyword=${keyword}` : "/api/searchhistory";
    const response = await this._fetch(url, { method: "DELETE" });
    return response.json();
  }

  getImageProxyUrl(imageUrl: string): string {
    if (this.isLibreTV) {
      try {
        const parsed = new URL(imageUrl);
        if (parsed.protocol !== "https:") return "";
        if (!/(^|\.)doubanio\.com$/i.test(parsed.hostname)) return parsed.href;
      } catch { return ""; }
    }
    return `${this.baseURL}/api/image-proxy?url=${encodeURIComponent(imageUrl)}`;
  }

  async getDoubanDetail(id:string,type:"movie"|"tv",mode:"quick"|"full"|"auto"="auto",signal?:AbortSignal):Promise<DoubanDetail> {
    if(!/^\d{4,15}$/.test(id))throw new Error("INVALID_DOUBAN_ID");
    const response=await this._fetch("/api/douban-detail?id="+encodeURIComponent(id)+"&type="+type+"&mode="+mode,{signal});
    const data=await response.json();
    if(data?.id!==id)throw new Error("INVALID_DOUBAN_DETAIL");
    return data;
  }

  async getMediaArtwork(type:"movie"|"tv",title:string,year:string,signal?:AbortSignal):Promise<MediaArtwork> {
    const p=new URLSearchParams({type,title,year});
    const response=await this._fetch("/api/media-artwork?"+p.toString(),{signal});
    return decodeMediaArtwork(await response.json(),type,title,year);
  }

  async getDoubanData(
    type: "movie" | "tv",
    tag: string,
    pageSize: number = 16,
    pageStart: number = 0,
    signal?:AbortSignal,
    paging?:{provider?:"mobile"|"legacy"}
  ): Promise<DoubanResponse> {
    const stable=this.isLibreTV&&paging&&(pageStart===0||paging.provider)?"&pagination=2"+(paging.provider?"&provider="+paging.provider:""):"";
    const url = `/api/douban?type=${type}&tag=${encodeURIComponent(tag)}&pageSize=${pageSize}&pageStart=${pageStart}`+stable;
    const response = await this._fetch(url,{signal});
    return response.json();
  }

  async searchVideos(query: string, signal?: AbortSignal,
    onProgress?: (items: SearchResult[]) => void): Promise<{ results: SearchResult[]; partial?: boolean }> {
    const url = `/api/search?q=${encodeURIComponent(query)}`;
    if (!this.isLibreTV) return (await this._fetch(url, { signal })).json();
    const base = this.baseURL,session=this.sessionScopeKey;
    const snapshotKey=JSON.stringify([session,query.trim()]),generation=++this.searchGeneration;
    this.searchSnapshots.delete(snapshotKey);
    const results = new Map<string, SearchResult>();
    const cursors = new Set<string>();
    const pending: { source: string; page: number }[] = [];
    const visited = new Set<string>();
    let cursor: string | null = "0", partial = false;
    const assertActive = () => {
      if (signal?.aborted) throw new Error("SEARCH_CANCELLED");
      if (base !== this.baseURL||session!==this.sessionScopeKey) throw new Error("SERVER_CHANGED");
    };
    const append = (items: SearchResult[]) => {
      assertActive();
      for (const item of items) results.set(item.source + "+" + item.id, item);
      onProgress?.(Array.from(results.values()));
    };
    const enqueue = (source: string, page: number) => {
      if (!/^[\w-]{1,120}$/.test(source) || !Number.isInteger(page) || page < 2 || page > 100) {
        partial = true; return;
      }
      const key = source + ":" + page;
      if (visited.has(key) || visited.size >= 200) { partial = true; return; }
      visited.add(key);
      pending.push({ source, page });
    };
    do {
      assertActive();
      if (cursors.has(cursor)) { partial = true; break; }
      cursors.add(cursor);
      let page;
      try {
        page = await (await this._fetch(url + "&cursor=" + encodeURIComponent(cursor), { signal })).json();
        if (!Array.isArray(page.results)) throw new Error("INVALID_SEARCH_RESPONSE");
      } catch (error) {
        assertActive();
        if (cursors.size === 1 || (error instanceof Error && error.message === "UNAUTHORIZED")) throw error;
        // A failed source batch must not discard confirmed results or queued pages.
        partial = true;
        break;
      }
      append(page.results as SearchResult[]);
      partial ||= Boolean(page.partial);
      for (const task of page.pendingPages || []) enqueue(task.source, task.page);
      cursor = typeof page.nextCursor === "string" ? page.nextCursor : null;
      if (cursors.size >= 84 && cursor) { partial = true; break; }
    } while (cursor !== null);
    // Independent workers publish completed pages immediately and refill their own slots.
    // Fatal failures stop the whole pagination phase, including already running requests.
    const pageController=new AbortController();
    const abortPages=()=>pageController.abort();
    signal?.addEventListener("abort",abortPages,{once:true});if(signal?.aborted)abortPages();
    const worker=async()=>{
      try{
        while(pending.length&&!pageController.signal.aborted){
          assertActive();const task=pending.shift()!;
          let page;
          try{
            const path="/api/search/one?q="+encodeURIComponent(query)+"&resourceId="+encodeURIComponent(task.source)+"&page="+task.page;
            page=await (await this._fetch(path,{signal:pageController.signal})).json();
            if(!Array.isArray(page.results))throw Error("INVALID_SEARCH_RESPONSE");
          }catch(error){
            assertActive();if(pageController.signal.aborted)return;
            if(error instanceof Error&&error.message==="UNAUTHORIZED")throw error;
            partial=true;continue;
          }
          if(pageController.signal.aborted)return;
          append(page.results as SearchResult[]);partial||=Boolean(page.truncated);
          if(page.nextPage!=null){if(page.nextPage<=task.page)partial=true;else enqueue(task.source,page.nextPage);}
        }
      }catch(error){abortPages();throw error;}
    };
    try{await Promise.all([worker(),worker(),worker()]);}
    finally{abortPages();signal?.removeEventListener("abort",abortPages);}
    assertActive();
    const found=Array.from(results.values());
    if(generation===this.searchGeneration&&!partial&&found.length<=1000&&found.every(x=>Array.isArray(x.episodes))){this.searchSnapshots.set(snapshotKey,{at:Date.now(),results:found.map(x=>({...x,episodes:[...x.episodes],directEpisodes:x.directEpisodes?[...x.directEpisodes]:undefined}))});while(this.searchSnapshots.size>6)this.searchSnapshots.delete(this.searchSnapshots.keys().next().value!);}
    return { results:found, partial };
  }

  async searchVideo(query: string, resourceId: string, signal?: AbortSignal): Promise<{ results: SearchResult[] }> {
    const url = `/api/search/one?q=${encodeURIComponent(query)}&resourceId=${encodeURIComponent(resourceId)}`;
    const response = await this._fetch(url, { signal });
    const { results } = await response.json();
    return { results: results.filter((item: any) => sameMediaTitle(item?.title, query)) };
  }

  async getResources(signal?: AbortSignal): Promise<ApiSite[]> {
    const url = `/api/search/resources`;
    const response = await this._fetch(url, { signal });
    return response.json();
  }

  async getVideoDetail(source: string, id: string, signal?: AbortSignal): Promise<VideoDetail & { episodes?: string[] }> {
    const url = `/api/detail?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`;
    const response = await this._fetch(url, { signal });
    return response.json();
  }
}

// 默认实例
export let api = new API();

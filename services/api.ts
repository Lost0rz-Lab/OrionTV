import AsyncStorage from "@react-native-async-storage/async-storage";
import CookieManager from "@react-native-cookies/cookies";

// region: --- Interface Definitions ---
export interface DoubanItem {
  title: string;
  poster: string;
  rate?: string;
}

export interface DoubanResponse {
  code: number;
  message: string;
  list: DoubanItem[];
  hasMore?: boolean;
  nextStart?: number;
}

export interface VideoDetail {
  id: string;
  title: string;
  poster: string;
  source: string;
  source_name: string;
  desc?: string;
  type?: string;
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
}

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
  public get isLibreTV(): boolean {
    try { return new URL(this.baseURL).pathname.replace(/\/$/, "") === "/orion"; }
    catch { return false; }
  }

  public setBaseUrl(url: string) {
    if (this.baseURL !== url) this.nativeCookie = "";
    this.baseURL = url;
  }

  private async refreshNativeCookie(): Promise<void> {
    try {
      const cookies = await CookieManager.get(this.baseURL);
      const value = cookies["__Host-lt_session"]?.value;
      if (value && /^[\w.-]+$/.test(value)) this.nativeCookie = "__Host-lt_session=" + value;
    } catch { /* Cookie jar behavior is verified by the session endpoint. */ }
  }

  public getPlaybackHeaders(url: string): Record<string, string> | undefined {
    if (!this.isLibreTV || !this.nativeCookie) return undefined;
    try {
      const target = new URL(url), base = new URL(this.baseURL);
      if (target.origin === base.origin && target.pathname === "/orion/api/play")
        return { Cookie: this.nativeCookie };
    } catch { /* Never attach credentials to an unrelated destination. */ }
    return undefined;
  }

  public async getSession(): Promise<{ ok: boolean; role: string }> {
    const result = await this._fetch("/api/session");
    const session = await result.json();
    await this.refreshNativeCookie();
    return session;
  }

  public setSessionRestorer(restorer: (() => Promise<boolean>) | null) {
    this.sessionRestorer = restorer;
  }

  private async _fetch(url: string, options: RequestInit = {}): Promise<Response> {
    if (!this.baseURL) {
      throw new Error("API_URL_NOT_SET");
    }

    const base = this.baseURL;
    if (this.isLibreTV) {
      const origin = new URL(base);
      if (origin.protocol !== "https:" || origin.username || origin.password)
        throw new Error("LIBRETV_HTTPS_REQUIRED");
      options = { ...options, credentials: "include", headers: {
        ...options.headers, Origin: origin.origin,
      } };
    }
    const response = await fetch(`${base}${url}`, options);

    if (response.status === 401) {
      // 会话过期：自动重登后重试一次（登录接口本身除外，避免循环）
      if (this.sessionRestorer && !url.startsWith("/api/login") && url !== "/api/session" && url !== "/api/logout") {
        const restored = await this.sessionRestorer();
        if (restored && this.baseURL === base) {
          const retryResponse = await fetch(`${base}${url}`, options);
          if (retryResponse.status === 401) {
            throw new Error("UNAUTHORIZED");
          }
          if (!retryResponse.ok) {
            throw new Error(`HTTP error! status: ${retryResponse.status}`);
          }
          return retryResponse;
        }
      }
      throw new Error("UNAUTHORIZED");
    }

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    return response;
  }

  async login(username?: string | undefined, password?: string): Promise<{ ok: boolean }> {
    const response = await this._fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    // 存储cookie到AsyncStorage
    const cookies = response.headers.get("Set-Cookie");
    if (this.isLibreTV) {
      const match = cookies?.match(/(?:^|,\s*)__Host-lt_session=([\w.-]+)/);
      this.nativeCookie = match ? "__Host-lt_session=" + match[1] : "";
      await this.refreshNativeCookie();
    } else if (cookies) {
      await AsyncStorage.setItem("authCookies", cookies);
    }

    return response.json();
  }

  async logout(): Promise<{ ok: boolean }> {
    const response = await this._fetch("/api/logout", {
      method: "POST",
    });
    this.nativeCookie = "";
    await AsyncStorage.setItem("authCookies", '');
    return response.json();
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

  async getDoubanData(
    type: "movie" | "tv",
    tag: string,
    pageSize: number = 16,
    pageStart: number = 0
  ): Promise<DoubanResponse> {
    const url = `/api/douban?type=${type}&tag=${encodeURIComponent(tag)}&pageSize=${pageSize}&pageStart=${pageStart}`;
    const response = await this._fetch(url);
    return response.json();
  }

  async searchVideos(query: string, signal?: AbortSignal): Promise<{ results: SearchResult[]; partial?: boolean }> {
    const url = `/api/search?q=${encodeURIComponent(query)}`;
    if (!this.isLibreTV) return (await this._fetch(url, { signal })).json();
    const results = new Map<string, SearchResult>();
    const cursors = new Set<string>();
    let cursor: string | null = "0", partial = false;
    do {
      if (cursors.has(cursor)) throw new Error("INVALID_SEARCH_CURSOR");
      cursors.add(cursor);
      const page = await (await this._fetch(url + "&cursor=" + encodeURIComponent(cursor), { signal })).json();
      for (const item of page.results as SearchResult[]) results.set(item.source + "+" + item.id, item);
      partial ||= Boolean(page.partial);
      cursor = typeof page.nextCursor === "string" ? page.nextCursor : null;
      if (cursors.size >= 84 && cursor) { partial = true; break; }
    } while (cursor !== null);
    return { results: Array.from(results.values()), partial };
  }

  async searchVideo(query: string, resourceId: string, signal?: AbortSignal): Promise<{ results: SearchResult[] }> {
    const url = `/api/search/one?q=${encodeURIComponent(query)}&resourceId=${encodeURIComponent(resourceId)}`;
    const response = await this._fetch(url, { signal });
    const { results } = await response.json();
    return { results: results.filter((item: any) => item.title === query )};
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

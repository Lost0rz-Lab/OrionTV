/**
 * 直连测速安全边界说明：
 * 1. 已实现的 URL 与重定向安全约束（JS safeDirectURL 与 tvOS 原生 OrionDirectProbe 严格一致）：
 *    - 强制仅允许 https: 协议与 443 端口，拒绝携带凭据、Fragment 或长度 > 4096 的 URL；
 *    - 拒绝 IPv4/IPv6 字面量（含纯数字 TLD 与 0x 十六进制变体）、单标签主机名及 .local/.lan/.internal 等内网后缀；
 *    - 拒绝 /orion、/orion/*、/media-proxy、/media-proxy/* 代理路径；
 *    - 初始请求、每一跳重定向（最多 3 跳 GET/HEAD）及最终响应 URL 均拦截与已配置 api.baseURL 同源的目标地址，
 *      防止外部片源通过 30x 重定向绕过已配置后端同源隔离。
 * 2. 尚未闭合的 DNS 解析层边界：
 *    - JS URL 与系统高层 NSURLSession 无法在 connect() 前审查系统 DNS 返回的 A/AAAA 目标 IP，因此恶意公网域名
 *      映射私网地址或跨连接 DNS Rebinding 仍未在套接字 IP 层拦截；当前依赖端口 443 标准 ATS TLS 证书校验、
 *      无凭据 ephemeralSessionConfiguration、重定向剥离敏感头及 <= 256 KiB 采样上限控制风险边界。
 */
import { NativeModules, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { storageConfig } from "@/services/storageConfig";
import { api, SearchResult } from "@/services/api";
import { freshSample } from "@/utils/tvSourcePolicy";

export type DirectSample = {
  status: "ok" | "failed" | "unavailable";
  responseMs?: number;
  speedMBps?: number;
  resolution?: string;
  at: number;
};

export type SourceAffinity = {
  ewmaSpeedMBps: number;
  ewmaResponseMs: number;
  okCount: number;
  failCount: number;
  at: number;
};

type NativeSample = {
  bytes: number;
  elapsedMs: number;
  responseMs: number;
  transferMs?: number;
  url: string;
  text?: string;
};

const AFFINITY_TTL_MS = 12 * 60 * 60 * 1000;
const native = () => NativeModules.OrionDirectProbe;
export const directBenchmarkAvailable = () => Platform.isTV && !!native()?.sample && api.isLibreTV;

export function safeDirectURL(raw?: string | null, blockedBaseUrl: string = api.baseURL || ""): string | undefined {
  try {
    if (!raw || raw.length > 4096) return;
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.hash ||
      (u.port && u.port !== "443") ||
      !host.includes(".") ||
      host.startsWith(".") ||
      host.endsWith(".") ||
      host.includes("..") ||
      /^[0-9.]+$/.test(host) ||
      /\.[0-9]+$/.test(host) ||
      /(?:^|\.)0x[0-9a-f]+(?:$|\.)/.test(host) ||
      host.includes(":") ||
      /\.(local|localhost|internal|lan|home\.arpa|localdomain|intranet|private|corp)$/.test(host) ||
      u.pathname === "/orion" ||
      u.pathname.startsWith("/orion/") ||
      u.pathname === "/media-proxy" ||
      u.pathname.startsWith("/media-proxy/")
    )
      return;
    if (blockedBaseUrl) {
      try {
        const configured = new URL(blockedBaseUrl);
        if (u.origin === configured.origin) return;
      } catch {
        // Ignore malformed configured base URL during pure URL check.
      }
    }
    return u.href;
  } catch {
    return undefined;
  }
}

export function directEpisode(item: SearchResult, index: number) {
  if (!api.isLibreTV || !Platform.isTV || item.directEpisodes?.length !== item.episodes.length) return;
  return safeDirectURL(item.directEpisodes[index]);
}

export function directHostKey(item: SearchResult, index = 0): string | undefined {
  const direct = directEpisode(item, index);
  if (!direct) return undefined;
  try {
    return item.source + "@" + new URL(direct).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

export function parsePlaylist(text: string, base: string): { url: string; resolution?: string; kind: "playlist" | "segment" } {
  if (!text.trimStart().startsWith("#EXTM3U")) throw Error("INVALID_PLAYLIST");
  const lines = text.split(/\r?\n/).map((x) => x.trim());
  const variants: { url: string; bandwidth: number; height?: string }[] = [];
  const segments: string[] = [];
  const groups: string[][] = [[]];
  const resolve = (v: string) => safeDirectURL(new URL(v, base).href);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const next = lines[i + 1],
        url = next && !next.startsWith("#") ? resolve(next) : undefined;
      if (url)
        variants.push({
          url,
          bandwidth: Number(line.match(/(?:^|,)BANDWIDTH=(\d+)/)?.[1] || line.match(/:BANDWIDTH=(\d+)/)?.[1] || 0),
          height: line.match(/RESOLUTION=\d+x(\d+)/)?.[1],
        });
    } else if (line.startsWith("#EXT-X-DISCONTINUITY")) {
      if (groups[groups.length - 1].length > 0) groups.push([]);
    } else if (line.startsWith("#EXTINF:")) {
      const next = lines[i + 1];
      if (next && !next.startsWith("#")) {
        const url = resolve(next);
        if (url) {
          segments.push(url);
          groups[groups.length - 1].push(url);
        }
      }
    }
  }

  if (variants.length) {
    variants.sort((a, b) => b.bandwidth - a.bandwidth);
    const chosen = variants.find((v) => v.bandwidth <= 8000000) || variants[variants.length - 1];
    return { url: chosen.url, resolution: chosen.height ? chosen.height + "P" : undefined, kind: "playlist" };
  }
  if (lines.some((l) => l.startsWith("#EXT-X-BYTERANGE")) || !segments.length) throw Error("UNSUPPORTED_PLAYLIST");

  const nonEmptyGroups = groups.filter((g) => g.length > 0);
  let primaryGroup = segments;
  if (nonEmptyGroups.length > 1) {
    primaryGroup = nonEmptyGroups.reduce((best, cur) => (cur.length >= best.length ? cur : best), nonEmptyGroups[0]);
  }
  return {
    url: primaryGroup[primaryGroup.length >= 5 ? 3 : Math.floor(primaryGroup.length / 2)],
    kind: "segment",
  };
}

const hash = (value: string) => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
};

export const sourceSampleKey = (item: SearchResult, index = 0) =>
  item.source + ":" + item.id + ":" + index + ":" + hash(directEpisode(item, index) || "");

// Scoped local-ISP source affinity EWMA memory (persisted across sessions).
const affinityTables = new Map<string, Record<string, SourceAffinity>>();
const affinityHydrated = new Set<string>();
const affinitySaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function currentAffinityKey(): string {
  return storageConfig.scopedKey("orion_source_affinity_v2") + ":" + (api.baseURL || "default");
}

function ensureAffinityLoaded(tableKey = currentAffinityKey()): Record<string, SourceAffinity> {
  let table = affinityTables.get(tableKey);
  if (!table) {
    table = {};
    affinityTables.set(tableKey, table);
    if (affinityTables.size > 8) affinityTables.delete(affinityTables.keys().next().value!);
  }
  if (!affinityHydrated.has(tableKey)) {
    affinityHydrated.add(tableKey);
    if (affinityHydrated.size > 16) affinityHydrated.delete(affinityHydrated.values().next().value!);
    void Promise.resolve(AsyncStorage.getItem(tableKey))
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return;
        const now = Date.now();
        const target = affinityTables.get(tableKey) || {};
        for (const [src, val] of Object.entries(parsed as Record<string, SourceAffinity>)) {
          if (
            val &&
            typeof val.ewmaSpeedMBps === "number" &&
            Number.isFinite(val.at) &&
            now - val.at < AFFINITY_TTL_MS &&
            !target[src]
          ) {
            target[src] = val;
          }
        }
        affinityTables.set(tableKey, target);
      })
      .catch(() => {});
  }
  return table;
}

function recordSourceAffinity(source: string, sample: DirectSample) {
  if (!source || sample.status === "unavailable") return;
  const tableKey = currentAffinityKey();
  const table = ensureAffinityLoaded(tableKey);
  const now = Date.now();
  const prev = table[source] && now - table[source].at < AFFINITY_TTL_MS ? table[source] : undefined;

  if (sample.status === "ok" && Number.isFinite(sample.speedMBps) && sample.speedMBps! > 0) {
    const speed = sample.speedMBps!;
    const rtt = sample.responseMs ?? 250;
    table[source] = {
      ewmaSpeedMBps: prev ? prev.ewmaSpeedMBps * 0.65 + speed * 0.35 : speed,
      ewmaResponseMs: prev ? prev.ewmaResponseMs * 0.65 + rtt * 0.35 : rtt,
      okCount: Math.min(50, (prev?.okCount || 0) + 1),
      failCount: Math.max(0, Math.floor((prev?.failCount || 0) * 0.8)),
      at: now,
    };
  } else if (sample.status === "failed") {
    table[source] = {
      ewmaSpeedMBps: prev ? prev.ewmaSpeedMBps * 0.6 : 0,
      ewmaResponseMs: prev ? Math.min(5000, prev.ewmaResponseMs * 1.25) : 2500,
      okCount: prev?.okCount || 0,
      failCount: Math.min(50, (prev?.failCount || 0) + 1),
      at: now,
    };
  } else {
    return;
  }

  const entries = Object.entries(table).filter(([, v]) => now - v.at < AFFINITY_TTL_MS);
  if (entries.length > 64) {
    entries.sort((a, b) => b[1].at - a[1].at);
    for (const [dropKey] of entries.slice(64)) delete table[dropKey];
  }

  if (!affinitySaveTimers.has(tableKey)) {
    const timer = setTimeout(() => {
      affinitySaveTimers.delete(tableKey);
      const latest = affinityTables.get(tableKey);
      if (latest) {
        void Promise.resolve(AsyncStorage.setItem(tableKey, JSON.stringify(latest))).catch(() => {});
      }
    }, 1200);
    if (typeof (timer as any)?.unref === "function") (timer as any).unref();
    affinitySaveTimers.set(tableKey, timer);
  }
}

export function getSourceAffinity(source: string, now = Date.now()): SourceAffinity | undefined {
  if (!source) return undefined;
  const entry = ensureAffinityLoaded()[source];
  if (!entry || !Number.isFinite(entry.at) || now - entry.at >= AFFINITY_TTL_MS) return undefined;
  return entry;
}

export function sourceAffinityScore(source: string, now = Date.now()): number {
  const entry = getSourceAffinity(source, now);
  if (!entry) return 0;
  const total = entry.okCount + entry.failCount;
  if (total === 0) return 0;
  const reliability = entry.okCount / total;
  if (entry.okCount === 0) return -1 - Math.min(2, entry.failCount * 0.3);
  return Math.max(0, entry.ewmaSpeedMBps * reliability - Math.min(1.2, entry.ewmaResponseMs / 2500));
}

export function prioritizeSourcesByAffinity<T extends { source: string }>(items: T[]): T[] {
  return items
    .map((item, idx) => ({ item, idx, affinity: sourceAffinityScore(item.source) }))
    .sort((a, b) => b.affinity - a.affinity || a.idx - b.idx)
    .map((x) => x.item);
}

const cleaned = new Set<string>();
const memory = new Map<string, DirectSample>();
let active = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw Error("PROBE_CANCELLED");
  if (active >= 2)
    await new Promise<void>((resolve, reject) => {
      const grant = () => {
        signal?.removeEventListener("abort", cancel);
        resolve();
      };
      const cancel = () => {
        const i = waiting.indexOf(grant);
        if (i >= 0) {
          waiting.splice(i, 1);
          reject(Error("PROBE_CANCELLED"));
        }
      };
      waiting.push(grant);
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
    });
  else active++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

let probeSequence = 0;
async function nativeSample(url: string, manifest: boolean, blockedBase: string, signal?: AbortSignal): Promise<NativeSample> {
  if (signal?.aborted) throw Error("PROBE_CANCELLED");
  if (!safeDirectURL(url, blockedBase)) throw Error("UNSAFE_DIRECT_URL");
  const bridge = native(),
    token = "probe-" + ++probeSequence;
  let result: NativeSample;
  if (bridge?.sampleCancelableWithOrigin && bridge?.cancelSample) {
    const cancel = () => {
      try {
        bridge.cancelSample(token);
      } catch {}
    };
    const pending = bridge.sampleCancelableWithOrigin(url, manifest, token, blockedBase);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
    try {
      result = await pending;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  } else if (bridge?.sampleCancelable && bridge?.cancelSample) {
    const cancel = () => {
      try {
        bridge.cancelSample(token);
      } catch {}
    };
    const pending = bridge.sampleCancelable(url, manifest, token);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
    try {
      result = await pending;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  } else if (bridge?.sampleWithOrigin) {
    result = await bridge.sampleWithOrigin(url, manifest, blockedBase);
  } else {
    result = await bridge.sample(url, manifest);
  }
  // Always re-verify final post-redirect URL against the exact same JS + blockedBase rules.
  const verifiedFinalUrl = safeDirectURL(result?.url || url, blockedBase);
  if (!verifiedFinalUrl) {
    throw Error("UNSAFE_DIRECT_REDIRECT");
  }
  return { ...result, url: verifiedFinalUrl };
}

const inflight = new Map<string, Promise<DirectSample>>();
// Each detail visit/manual refresh owns a bounded independent cache and inflight set.
export type DirectBenchmarkSession = {
  memory: Map<string, DirectSample>;
  inflight: Map<string, Promise<DirectSample>>;
  hosts: Map<string, DirectSample>;
};

export function createDirectBenchmarkSession(): DirectBenchmarkSession {
  return { memory: new Map(), inflight: new Map(), hosts: new Map() };
}

export async function benchmarkDirect(
  item: SearchResult,
  index = 0,
  signal?: AbortSignal,
  session?: DirectBenchmarkSession
): Promise<DirectSample> {
  const cache = session?.memory || memory,
    pending = session?.inflight || inflight;
  const blockedBase = api.baseURL || "";
  const direct = directEpisode(item, index),
    id = sourceSampleKey(item, index),
    table = storageConfig.scopedKey("orion_direct_speed_table_v1"),
    key = table + ":" + id;
  if (!direct || !directBenchmarkAvailable()) return { status: "unavailable", at: Date.now() };
  if (!cleaned.has(table)) {
    cleaned.add(table);
    if (cleaned.size > 32) cleaned.delete(cleaned.values().next().value!);
    void AsyncStorage.removeItem(table).catch(() => {
      cleaned.delete(table);
    });
  }
  for (const [k, v] of cache) if (!freshSample(v)) cache.delete(k);
  const cached = cache.get(key);
  if (cached) return cached;
  const existing = pending.get(key);
  if (existing) {
    const prior = await existing;
    if (signal?.aborted) return { status: "unavailable", at: Date.now() };
    if (prior.status !== "unavailable") return prior;
    if (pending.get(key) === existing) pending.delete(key);
    return benchmarkDirect(item, index, signal, session);
  }
  const run = withSlot<DirectSample>(async () => {
    if (signal?.aborted) return { status: "unavailable", at: Date.now() };
    let result: DirectSample;
    try {
      let url = direct,
        resolution: string | undefined,
        manifestMs = 0;
      if (!/\.(mp4|m4v|mov|ts)(?:$|\?)/i.test(url)) {
        let segment = false;
        for (let depth = 0; depth < 3; depth++) {
          if (signal?.aborted) return { status: "unavailable", at: Date.now() };
          const response: NativeSample = await nativeSample(url, true, blockedBase, signal);
          const parsed = parsePlaylist(response.text || "", response.url || url);
          if (!safeDirectURL(parsed.url, blockedBase)) throw Error("UNSAFE_PLAYLIST_URL");
          manifestMs += response.elapsedMs;
          resolution = parsed.resolution || resolution;
          url = parsed.url;
          if (parsed.kind === "segment") {
            segment = true;
            break;
          }
        }
        if (!segment) throw Error("PLAYLIST_DEPTH");
      }
      if (signal?.aborted) return { status: "unavailable", at: Date.now() };
      const sample: NativeSample = await nativeSample(url, false, blockedBase, signal);
      if (sample.bytes < 1 || !Number.isFinite(sample.elapsedMs) || sample.elapsedMs <= 0) throw Error("EMPTY_SAMPLE");
      const payloadMs =
        Number.isFinite(sample.transferMs) && sample.transferMs! > 0
          ? sample.transferMs!
          : Math.max(10, sample.elapsedMs - Math.min(Math.max(0, sample.responseMs || 0), sample.elapsedMs * 0.8));
      result = {
        status: "ok",
        responseMs: Math.round(manifestMs + sample.responseMs),
        speedMBps: sample.bytes >= 16384 ? sample.bytes / 1000 / payloadMs : undefined,
        resolution,
        at: Date.now(),
      };
    } catch {
      result = { status: signal?.aborted ? "unavailable" : "failed", at: Date.now() };
    }
    if (!signal?.aborted) {
      cache.set(key, result);
      if (cache.size > 250) cache.delete(cache.keys().next().value!);
      const hostKey = directHostKey(item, index);
      if (hostKey && session?.hosts) {
        session.hosts.set(hostKey, result);
        if (session.hosts.size > 128) session.hosts.delete(session.hosts.keys().next().value!);
      }
      recordSourceAffinity(item.source, result);
    }
    return signal?.aborted ? { status: "unavailable", at: Date.now() } : result;
  }, signal).catch(() => ({ status: signal?.aborted ? "unavailable" : "failed", at: Date.now() }) as DirectSample);
  pending.set(key, run);
  try {
    return await run;
  } finally {
    if (pending.get(key) === run) pending.delete(key);
  }
}

export function sampleLabel(sample?: DirectSample) {
  if (!sample) return "直连测速中";
  if (sample.status === "unavailable") return "无 HTTPS 直连";
  if (sample.status === "failed") return "直连失败";
  return [
    sample.resolution,
    sample.responseMs !== undefined ? sample.responseMs + "ms" : null,
    sample.speedMBps !== undefined ? sample.speedMBps.toFixed(2) + " MB/s" : "样本过小",
  ]
    .filter(Boolean)
    .join(" · ");
}

import { useEffect, useMemo, useRef, useState } from "react";
import { freshSample } from "@/utils/tvSourcePolicy";
import { api, SearchResult } from "@/services/api";
import {
  benchmarkDirect,
  directBenchmarkAvailable,
  sourceSampleKey,
  DirectSample,
  directEpisode,
  directHostKey,
  prioritizeSourcesByAffinity,
  sourceAffinityScore,
  DirectBenchmarkSession,
  createDirectBenchmarkSession,
} from "@/services/directBenchmark";
import { storageConfig } from "@/services/storageConfig";

const EMPTY_SAMPLES: Record<string, DirectSample> = {};

export type DirectSampleOptions = {
  maxProbes?: number;
  fastEnoughMBps?: number;
  primarySourceKey?: string;
  seedSamples?: Record<string, DirectSample>;
  reuseSameHost?: boolean;
};

export function speedTone(sample: DirectSample | undefined, hasDirect: boolean): { dot: string; text: string } {
  if (!hasDirect) return { dot: "#94A3B8", text: "#94A3B8" };
  if (!sample || !freshSample(sample)) return { dot: "#60A5FA", text: "#CBD5E1" };
  if (sample.status === "ok" && (sample.speedMBps || 0) >= 1) return { dot: "#34D399", text: "#6EE7B7" };
  if (sample.status === "ok") return { dot: "#FBBF24", text: "#FDE68A" };
  return { dot: "#F87171", text: "#FCA5A5" };
}

type Scheduler = {
  active: boolean;
  running: Map<string, AbortController>;
  pending: Map<string, SearchResult>;
  samples: Record<string, DirectSample>;
  maxProbes?: number;
  fastEnoughMBps?: number;
  primarySampleKey?: string;
  pump: () => void;
};

export function useDirectSamples(
  results: SearchResult[],
  index: number,
  enabled: boolean,
  session?: DirectBenchmarkSession,
  options?: DirectSampleOptions
) {
  const scope = JSON.stringify([api.sessionScopeKey, storageConfig.scope]);
  const ownedSession = useMemo(() => createDirectBenchmarkSession(), [scope, enabled]);
  const actual = session || ownedSession;
  const maxProbes = options?.maxProbes;
  const fastEnoughMBps = options?.fastEnoughMBps;
  const primarySourceKey = options?.primarySourceKey;
  const reuseSameHost = options?.reuseSameHost;
  const seedSamples = options?.seedSamples;

  const signature = results.map((item) => sourceSampleKey(item, index)).join("|");
  const scheduler = useRef<Scheduler | null>(null);
  const [state, setState] = useState<{
    scope: string;
    session: DirectBenchmarkSession;
    index: number;
    samples: Record<string, DirectSample>;
  } | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setRevision((v) => v + 1), 60000);
    return () => clearInterval(timer);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !directBenchmarkAvailable()) return;
    const initialSamples: Record<string, DirectSample> = {};
    if (seedSamples) {
      for (const [k, v] of Object.entries(seedSamples)) {
        if (freshSample(v)) initialSamples[k] = v;
      }
    }
    const s: Scheduler = {
      active: true,
      running: new Map(),
      pending: new Map(),
      samples: initialSamples,
      maxProbes,
      fastEnoughMBps,
      pump: () => {},
    };
    if (Object.keys(initialSamples).length > 0) {
      setState({ scope, session: actual, index, samples: initialSamples });
    }
    const valid = () => s.active && scope === JSON.stringify([api.sessionScopeKey, storageConfig.scope]);
    s.pump = () => {
      if (valid() && s.fastEnoughMBps && s.fastEnoughMBps > 0) {
        const primaryDone = !s.primarySampleKey || Boolean(freshSample(s.samples[s.primarySampleKey]));
        const hasFast = Object.values(s.samples).some(
          (v) => freshSample(v) && v.status === "ok" && (v.speedMBps || 0) >= s.fastEnoughMBps!
        );
        if (primaryDone && hasFast) {
          s.pending.clear();
          return;
        }
      }
      while (valid() && s.running.size < 2 && s.pending.size) {
        const next = Array.from(s.pending.entries()).find(([key]) => !s.running.has(key));
        if (!next) break;
        const [key, item] = next;
        s.pending.delete(key);
        const controller = new AbortController();
        s.running.set(key, controller);
        void benchmarkDirect(item, index, controller.signal, actual)
          .then((sample) => {
            if (valid() && !controller.signal.aborted) {
              s.samples = {
                ...Object.fromEntries(
                  Object.entries(s.samples)
                    .filter(([k, v]) => k !== key && freshSample(v))
                    .slice(-249)
                ),
                [key]: sample,
              };
              setState({ scope, session: actual, index, samples: s.samples });
            }
          })
          .catch(() => {})
          .finally(() => {
            if (s.running.get(key) === controller) s.running.delete(key);
            s.pump();
          });
      }
    };
    scheduler.current = s;
    return () => {
      s.active = false;
      s.pending.clear();
      for (const c of s.running.values()) c.abort();
      scheduler.current = null;
    };
  }, [scope, index, enabled, actual]);

  useEffect(() => {
    const s = scheduler.current;
    if (!s || !enabled) return;
    s.maxProbes = maxProbes;
    s.fastEnoughMBps = fastEnoughMBps;

    const directCandidates = results.filter((item) => !!directEpisode(item, index));
    const prioritized =
      typeof prioritizeSourcesByAffinity === "function" ? prioritizeSourcesByAffinity(directCandidates) : directCandidates;

    let orderedCandidates = prioritized;
    let primarySampleKey: string | undefined;
    if (primarySourceKey) {
      const primaryIdx = prioritized.findIndex((item) => item.source + ":" + item.id === primarySourceKey);
      if (primaryIdx >= 0) {
        const primaryItem = prioritized[primaryIdx];
        primarySampleKey = sourceSampleKey(primaryItem, index);
        if (primaryIdx > 0) {
          orderedCandidates = [primaryItem, ...prioritized.slice(0, primaryIdx), ...prioritized.slice(primaryIdx + 1)];
        }
      }
    }
    s.primarySampleKey = primarySampleKey;

    let reusedChanged = false;
    if (seedSamples) {
      for (const item of orderedCandidates) {
        const k = sourceSampleKey(item, index);
        if (!freshSample(s.samples[k]) && freshSample(seedSamples[k])) {
          s.samples = { ...s.samples, [k]: seedSamples[k] };
          reusedChanged = true;
        }
      }
    }
    if (reuseSameHost && actual.hosts?.size && typeof directHostKey === "function") {
      for (const item of orderedCandidates) {
        const k = sourceSampleKey(item, index);
        if (!freshSample(s.samples[k])) {
          const hKey = directHostKey(item, index);
          const hostHit = hKey ? actual.hosts.get(hKey) : undefined;
          if (freshSample(hostHit)) {
            s.samples = { ...s.samples, [k]: hostHit! };
            reusedChanged = true;
          }
        }
      }
    }
    if (reusedChanged) {
      setState({ scope, session: actual, index, samples: s.samples });
    }

    const cappedCandidates =
      typeof maxProbes === "number" && maxProbes > 0 ? orderedCandidates.slice(0, maxProbes) : orderedCandidates;
    const desired = new Map(cappedCandidates.map((item) => [sourceSampleKey(item, index), item]));

    for (const key of s.pending.keys()) if (!desired.has(key)) s.pending.delete(key);
    for (const [key, c] of s.running) if (!desired.has(key)) c.abort();
    for (const [key, item] of desired) {
      if ((!s.running.has(key) || s.running.get(key)?.signal.aborted) && !s.pending.has(key) && !freshSample(s.samples[key])) {
        s.pending.set(key, item);
      }
    }
    // Let initial details and native images start first; high-affinity candidates run first.
    const timer = setTimeout(() => s.pump(), 240);
    return () => clearTimeout(timer);
  }, [signature, scope, index, enabled, revision, actual, maxProbes, fastEnoughMBps, primarySourceKey, reuseSameHost, seedSamples]);

  return useMemo(() => {
    if (!enabled) return EMPTY_SAMPLES;
    if (state?.scope === scope && state.session === actual && state.index === index) {
      return Object.fromEntries(Object.entries(state.samples).filter(([, v]) => freshSample(v)));
    }
    if (seedSamples) {
      return Object.fromEntries(Object.entries(seedSamples).filter(([, v]) => freshSample(v)));
    }
    return EMPTY_SAMPLES;
  }, [enabled, state, scope, actual, index, revision, seedSamples]);
}

export function rankDirect<T extends SearchResult>(items: T[], samples: Record<string, DirectSample>, index: number): T[] {
  const affinityOf = (source: string) => (typeof sourceAffinityScore === "function" ? sourceAffinityScore(source) : 0);
  const score = (item: T) => {
    const raw = samples[sourceSampleKey(item, index)],
      sample = freshSample(raw) ? raw : undefined;
    if (sample?.status === "ok" && Number.isFinite(sample.speedMBps) && sample.speedMBps! > 0)
      return [0, -sample.speedMBps!, sample.responseMs ?? Number.MAX_SAFE_INTEGER];
    if (sample?.status === "ok") return [1, 0, sample.responseMs ?? Number.MAX_SAFE_INTEGER];
    if (!sample && directEpisode(item, index)) return [2, -affinityOf(item.source), 0];
    if (!sample && !directEpisode(item, index)) return [3, -affinityOf(item.source), 0];
    return [4, 0, 0];
  };
  return items
    .map((item, idx) => ({ item, index: idx, score: score(item) }))
    .sort((a, b) => a.score[0] - b.score[0] || a.score[1] - b.score[1] || a.score[2] - b.score[2] || a.index - b.index)
    .map((x) => x.item);
}

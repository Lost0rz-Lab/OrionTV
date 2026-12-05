import { api, SearchResult } from "./api";
import type { DirectSample } from "./directBenchmark";
import { exactPlaybackIdentity } from "@/utils/tvSourcePolicy";

type Kind = "search" | "play";
type Entry = {
  kind: Kind;
  scope: string;
  expires: number;
  selected: SearchResult;
  items: SearchResult[];
  samples?: Record<string, DirectSample>;
};

const entries = new Map<string, Entry>();
let sequence = 0;

const clone = (x: SearchResult): SearchResult => ({
  ...x,
  episodes: [...x.episodes],
  directEpisodes: x.directEpisodes ? [...x.directEpisodes] : undefined,
});

const cloneSamples = (samples?: Record<string, DirectSample>): Record<string, DirectSample> | undefined => {
  if (!samples) return undefined;
  const copy: Record<string, DirectSample> = {};
  for (const [k, v] of Object.entries(samples)) {
    if (v && typeof v === "object") copy[k] = { ...v };
  }
  return Object.keys(copy).length > 0 ? copy : undefined;
};

function prune() {
  for (const [k, v] of entries) if (v.expires <= Date.now() || v.scope !== api.sessionScopeKey) entries.delete(k);
}

// In-memory short-lived route handoff. Never serialize media URLs into route params.
export function createSelectionHandoff(
  kind: Kind,
  selected: SearchResult,
  items: SearchResult[] = [],
  samples?: Record<string, DirectSample>
): string {
  prune();
  const token = kind + "-" + ++sequence;
  const copiedSamples = cloneSamples(samples);
  entries.set(token, {
    kind,
    scope: api.sessionScopeKey,
    expires: Date.now() + 45000,
    selected: clone(selected),
    items: items.slice(0, 128).map(clone),
    ...(copiedSamples ? { samples: copiedSamples } : {}),
  });
  while (entries.size > 12) entries.delete(entries.keys().next().value!);
  return token;
}

export function readSelectionHandoff(
  token: string | undefined,
  kind: Kind,
  source: string,
  id: string,
  title: string
): { selected: SearchResult; items: SearchResult[]; samples?: Record<string, DirectSample> } | undefined {
  prune();
  const entry = token ? entries.get(token) : undefined;
  if (!entry || entry.kind !== kind || !exactPlaybackIdentity(entry.selected, source, id, title)) return;
  const copiedSamples = cloneSamples(entry.samples);
  return {
    selected: clone(entry.selected),
    items: entry.items.map(clone),
    ...(copiedSamples ? { samples: copiedSamples } : {}),
  };
}

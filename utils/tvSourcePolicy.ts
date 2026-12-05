import { sameSourceWork } from "./tvMediaIdentity";

export type Candidate = {
  source: string;
  id: string | number;
  title: string;
  year?: string;
  type_name?: string;
  episodes: string[];
};

export type Sample = {
  status: string;
  speedMBps?: number;
  responseMs?: number;
  at: number;
};

export const DIRECT_SAMPLE_TTL = 600000;

export function freshSample(s: Sample | undefined, now = Date.now()) {
  return !!s && Number.isFinite(s.at) && s.at <= now && now - s.at < DIRECT_SAMPLE_TTL;
}

export function chooseMeasuredSource<T extends Candidate>(
  selected: T | undefined,
  items: T[],
  index: number,
  getSample: (x: T, index: number) => Sample | undefined,
  now = Date.now()
): T | undefined {
  if (!selected || !selected.year || !selected.type_name || !Number.isInteger(index) || index < 0) return;
  return items
    .filter((x) => sameSourceWork(x, selected) && x.episodes.length === selected.episodes.length && !!x.episodes[index])
    .map((item) => ({ item, sample: getSample(item, index) }))
    .filter((x) => freshSample(x.sample, now) && x.sample?.status === "ok" && Number.isFinite(x.sample.speedMBps) && x.sample.speedMBps! > 0)
    .sort((a, b) => b.sample!.speedMBps! - a.sample!.speedMBps! || (a.sample!.responseMs ?? Infinity) - (b.sample!.responseMs ?? Infinity))[0]
    ?.item;
}

// Smart local-network source selector supporting movies, series, resume & historical ISP affinity.
export function chooseBestPlaybackSource<T extends Candidate>(
  selected: T | undefined,
  items: T[],
  index: number,
  getSample: (x: T, index: number) => Sample | undefined,
  getAffinityScore?: (source: string) => number,
  now = Date.now()
): T | undefined {
  if (!selected || !selected.year || !selected.type_name || !Number.isInteger(index) || index < 0) return;
  const measured = chooseMeasuredSource(selected, items, index, getSample, now);
  const currentSample = getSample(selected, index);
  const currentOk =
    freshSample(currentSample, now) &&
    currentSample?.status === "ok" &&
    Number.isFinite(currentSample.speedMBps) &&
    currentSample.speedMBps! > 0;

  if (measured) {
    if (measured.source === selected.source && String(measured.id) === String(selected.id)) return selected;
    if (!currentOk) return measured;
    const measuredSample = getSample(measured, index);
    const currentSpeed = currentSample!.speedMBps!;
    const bestSpeed = measuredSample?.speedMBps || 0;
    if (currentSpeed < 1.5 || bestSpeed >= currentSpeed * 1.15) return measured;
    return selected;
  }

  if (!getAffinityScore) return undefined;
  const currentFailed = freshSample(currentSample, now) && currentSample?.status === "failed";
  const currentAffinity = getAffinityScore(selected.source);
  const compatible = items
    .filter((x) => sameSourceWork(x, selected) && x.episodes.length === selected.episodes.length && !!x.episodes[index])
    .filter((x) => {
      const s = getSample(x, index);
      return !(freshSample(s, now) && s?.status === "failed");
    })
    .map((item) => ({ item, score: getAffinityScore(item.source) }))
    .filter((x) => x.score >= 1.5)
    .sort((a, b) => b.score - a.score);

  const top = compatible[0];
  if (!top) return undefined;
  if (currentFailed || top.score >= Math.max(1.8, currentAffinity + 1.0)) return top.item;
  return undefined;
}

export function exactPlaybackIdentity(
  x: { source: string; id: string | number; title: string } | null | undefined,
  source: string,
  id: string,
  title: string
) {
  return !!x && x.source === source && String(x.id) === String(id) && x.title === title;
}

// Read episodes only from the exact selected record, never the first record sharing its source.
export function exactPlaybackEpisodes(
  x: { source: string; id: string | number; title: string; episodes: string[] } | null | undefined,
  source: string,
  id: string,
  title: string
): string[] {
  return x && exactPlaybackIdentity(x, source, id, title) && Array.isArray(x.episodes) ? x.episodes : [];
}

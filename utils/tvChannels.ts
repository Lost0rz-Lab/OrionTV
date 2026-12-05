// Content channel is presentation identity; provider media type remains movie/tv.
export type TVChannel = "movie" | "tv" | "anime" | "documentary";

const feeds = {
  movie: { label: "电影", type: "movie", tag: "热门" },
  tv: { label: "电视剧", type: "tv", tag: "热门" },
  anime: { label: "动漫", type: "tv", tag: "日本动画" },
  documentary: { label: "纪录片", type: "tv", tag: "纪录片" },
} as const;

const MOVIE_PREFERRED_TAGS = [
  "热门",
  "最新",
  "豆瓣高分",
  "冷门佳片",
  "经典",
  "华语",
  "欧美",
  "韩国",
  "日本",
  "科幻",
  "悬疑",
  "动作",
  "喜剧",
  "爱情",
  "动画",
  "恐怖",
  "top250",
];

const TV_PREFERRED_TAGS = ["热门", "国产剧", "美剧", "英剧", "韩剧", "日剧", "港剧", "综艺"];
const DEDICATED_TV_CHANNELS = new Set(["日本动画", "纪录片"]);

export function channelForFeed(type: "movie" | "tv", tag: unknown): TVChannel {
  if (type === "movie") return "movie";
  return tag === "日本动画" ? "anime" : tag === "纪录片" ? "documentary" : "tv";
}

export function channelFeed(channel: TVChannel) {
  return feeds[channel];
}

export function channelAvailable(channel: TVChannel, categories?: { movie: string[]; tv: string[] }) {
  const feed = channelFeed(channel);
  return Array.isArray(categories?.[feed.type]) && categories![feed.type].includes(feed.tag);
}

export function channelFilterTags(channel: TVChannel, categories?: { movie: string[]; tv: string[] }): string[] {
  const feed = channelFeed(channel);
  if (channel === "anime" || channel === "documentary") return [feed.tag];
  const serverList = Array.isArray(categories?.[feed.type]) ? categories![feed.type] : [];
  if (!serverList.length) return [feed.tag];
  const preferred = channel === "movie" ? MOVIE_PREFERRED_TAGS : TV_PREFERRED_TAGS;
  const availableSet = new Set(serverList);
  const ordered = preferred.filter((t) => availableSet.has(t));
  for (const raw of serverList) {
    if (channel === "tv" && DEDICATED_TV_CHANNELS.has(raw)) continue;
    if (!ordered.includes(raw)) ordered.push(raw);
    if (ordered.length >= 12) break;
  }
  return ordered.length ? ordered : [feed.tag];
}

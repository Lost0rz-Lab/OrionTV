import { useCallback } from "react";
import { normalizedMediaYear } from "@/utils/tvMediaIdentity";
import { DoubanDetail } from "@/services/api";
import { doubanScope, doubanSubjectKey, loadDoubanSubject } from "@/services/tvDoubanSubject";
import { useSettingsStore } from "@/stores/settingsStore";
import useAuthStore from "@/stores/authStore";
import { useTVTransientMetadata } from "./useTVTransientMetadata";

export function useTVDoubanDetail(
  id: string | undefined,
  type: "movie" | "tv",
  title: string,
  year: string,
  active: boolean
) {
  const enabled = useSettingsStore((s) => s.serverConfig?.Capabilities?.doubanDetail === true);
  // Subscribe to apiBaseUrl so doubanScope() recomputes when server address changes.
  useSettingsStore((s) => s.apiBaseUrl);
  const signedIn = useAuthStore((s) => s.isLoggedIn);
  const scope = doubanScope();
  const key = id ? doubanSubjectKey(id, type) : "";
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!id) return undefined;
      return loadDoubanSubject(id, type, signal);
    },
    [id, type]
  );
  const entry = useTVTransientMetadata<DoubanDetail>(scope, key, enabled && signedIn && active, load, "douban");
  const data = entry?.data;
  if (
    data &&
    (data.title !== title ||
      (normalizedMediaYear(year) &&
        normalizedMediaYear(data.year) &&
        normalizedMediaYear(data.year) !== normalizedMediaYear(year)))
  )
    return undefined;
  return entry;
}

import { create } from "zustand";
import { useSettingsStore } from "@/stores/settingsStore";
import useDetailStore, { sourcesSelector } from "./detailStore";

interface SourceState {
  toggleResourceEnabled: (resourceKey: string, knownKeys?: string[]) => void;
}

const useSourceStore = create<SourceState>(() => ({
  toggleResourceEnabled: (resourceKey: string, knownKeys?: string[]) => {
    const { videoSource, setVideoSource } = useSettingsStore.getState();
    const baseSources: Record<string, boolean> = { ...videoSource.sources };
    if (knownKeys?.length) {
      for (const k of knownKeys) {
        if (!(k in baseSources)) {
          baseSources[k] = videoSource.enabledAll;
        }
      }
    }
    const currentlyEnabled = videoSource.enabledAll ? (baseSources[resourceKey] ?? true) : Boolean(baseSources[resourceKey]);
    const newEnabledSources = { ...baseSources, [resourceKey]: !currentlyEnabled };
    const values = Object.values(newEnabledSources);

    setVideoSource({
      enabledAll: values.length > 0 && values.every(Boolean),
      sources: newEnabledSources,
    });
  },
}));

export const useSources = () => useDetailStore(sourcesSelector);

export default useSourceStore;

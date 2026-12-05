import type { AVPlaybackStatus } from "expo-av";

type VideoInitializer = {
  setPositionAsync: (position: number) => Promise<AVPlaybackStatus>;
  playAsync: () => Promise<AVPlaybackStatus>;
  pauseAsync: () => Promise<AVPlaybackStatus>;
};

export async function initializePlayback(
  video: VideoInitializer,
  loaded: AVPlaybackStatus,
  position: number,
  current: () => boolean,
  foreground: () => boolean
): Promise<AVPlaybackStatus | undefined> {
  if (!current()) return;
  if (!loaded.isLoaded) throw Error("VIDEO_NOT_LOADED");
  let status = loaded;
  if (position > 0) {
    const safePosition =
      typeof loaded.durationMillis === "number" && loaded.durationMillis > 5000 && position >= loaded.durationMillis - 2000
        ? Math.max(0, loaded.durationMillis - 5000)
        : position;
    const next = await video.setPositionAsync(safePosition);
    if (!current()) return;
    if (!next.isLoaded) throw Error("VIDEO_POSITION_FAILED");
    status = next;
  }
  if (foreground()) {
    const next = await video.playAsync();
    if (!current()) return;
    if (!next.isLoaded) throw Error("VIDEO_START_FAILED");
    status = next;
    // The app may have backgrounded while native playback was starting.
    if (!foreground()) {
      const paused = await video.pauseAsync();
      if (!current()) return;
      if (!paused.isLoaded) throw Error("VIDEO_PAUSE_FAILED");
      status = paused;
    }
  }
  return status;
}

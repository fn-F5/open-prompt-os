/** Hard 30-second video clip window matching VIDEO_REVERSE_ENGINEER_MAX_DURATION_SEC. */
export const MAX_VIDEO_CLIP_DURATION_SEC = 30;

export interface ParsedYouTubeLink {
  readonly videoId: string;
  readonly canonicalUrl: string;
  readonly isShorts: boolean;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeUrl(raw: string): ParsedYouTubeLink | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/^m\./, "");
  let videoId: string | null = null;
  let isShorts = false;

  if (host === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments[0] === "watch") {
      videoId = parsed.searchParams.get("v");
    } else if (segments[0] === "shorts" && segments[1]) {
      videoId = segments[1];
      isShorts = true;
    } else if (segments[0] === "embed" && segments[1]) {
      videoId = segments[1];
    }
  }

  if (!videoId || !YOUTUBE_ID_RE.test(videoId)) {
    return null;
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    isShorts,
  };
}

/**
 * Clamps any start/end playback timestamp into a valid 1–30s clip window.
 */
export function computeTrimWindow(
  currentTimeSec: number,
  durationSec?: number,
): { startOffsetSec: number; endOffsetSec: number } {
  const safeStart = Math.max(0, Math.floor(Number.isFinite(currentTimeSec) ? currentTimeSec : 0));
  const maxWindow = MAX_VIDEO_CLIP_DURATION_SEC;
  const rawEnd = safeStart + maxWindow;
  const boundedEnd =
    durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
      ? Math.min(rawEnd, Math.max(safeStart + 1, Math.ceil(durationSec)))
      : rawEnd;

  return {
    startOffsetSec: safeStart,
    endOffsetSec: Math.min(safeStart + maxWindow, Math.max(safeStart + 1, boundedEnd)),
  };
}

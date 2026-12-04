import type { ExtensionMessage } from "../lib/messages.js";
import { computeTrimWindow, parseYouTubeUrl } from "../lib/youtube.js";

const BUTTON_ID = "opos-youtube-get-prompt-btn";

function getVideoPlaybackState(): { currentTime: number; duration: number | undefined } {
  const video = document.querySelector<HTMLVideoElement>("video.html5-main-video, video");
  if (!video) return { currentTime: 0, duration: undefined };
  return {
    currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
    duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
  };
}

function getYouTubeTitle(): string | undefined {
  const heading =
    document.querySelector<HTMLElement>("h1.ytd-watch-metadata yt-formatted-string") ??
    document.querySelector<HTMLElement>("ytd-reel-video-renderer[is-active] h2") ??
    document.querySelector<HTMLElement>("title");
  return heading?.textContent?.replace(/\s*-\s*YouTube\s*$/i, "").trim() || undefined;
}

function triggerExtract(autoRun = true): void {
  const parsed = parseYouTubeUrl(window.location.href);
  if (!parsed) return;
  const { currentTime, duration } = getVideoPlaybackState();
  const { startOffsetSec, endOffsetSec } = computeTrimWindow(currentTime, duration);

  const msg: ExtensionMessage = {
    type: "OPEN_YOUTUBE_PROMPT",
    payload: {
      youtubeUrl: parsed.canonicalUrl,
      startOffsetSec,
      endOffsetSec,
      title: getYouTubeTitle(),
      autoRun,
    },
  };
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {
      // Extension was reloaded while tab was open
    });
  } catch {
    // Extension context invalidated after reload — ignore cleanly
  }
}

function createButton(): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.id = BUTTON_ID;
  btn.type = "button";
  btn.textContent = "✦ Get Prompt";
  btn.title = "Extract a copy-ready AI video prompt from this timestamp with Open Prompt OS";
  Object.assign(btn.style, {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    height: "36px",
    padding: "0 14px",
    marginLeft: "8px",
    borderRadius: "18px",
    border: "1px solid rgba(249, 115, 22, 0.55)",
    background: "linear-gradient(135deg, #f97316 0%, #ea580c 100%)",
    color: "#ffffff",
    fontSize: "13px",
    fontWeight: "600",
    fontFamily: "Inter, Roboto, system-ui, sans-serif",
    cursor: "pointer",
    whiteSpace: "nowrap",
    flexShrink: "0",
    boxShadow: "0 2px 10px rgba(249, 115, 22, 0.25)",
  });
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    triggerExtract(true);
  });
  return btn;
}

function injectButtonIfNeeded(): void {
  const parsed = parseYouTubeUrl(window.location.href);
  const existing = document.getElementById(BUTTON_ID);
  if (!parsed) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const watchActions = document.querySelector<HTMLElement>(
    "ytd-watch-metadata #top-level-buttons-computed, #actions #top-level-buttons-computed",
  );
  if (watchActions) {
    watchActions.appendChild(createButton());
    return;
  }

  const shortsActions = document.querySelector<HTMLElement>(
    "ytd-reel-video-renderer[is-active] #actions",
  );
  if (shortsActions) {
    const btn = createButton();
    btn.style.marginLeft = "0";
    btn.style.marginTop = "10px";
    btn.style.height = "32px";
    btn.style.padding = "0 10px";
    btn.style.fontSize = "11px";
    shortsActions.prepend(btn);
  }
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === "GET_YOUTUBE_STATE") {
    const parsed = parseYouTubeUrl(window.location.href);
    if (!parsed) {
      sendResponse({ ok: false });
      return false;
    }
    const { currentTime, duration } = getVideoPlaybackState();
    const { startOffsetSec, endOffsetSec } = computeTrimWindow(currentTime, duration);
    sendResponse({
      ok: true,
      youtubeUrl: parsed.canonicalUrl,
      startOffsetSec,
      endOffsetSec,
      title: getYouTubeTitle(),
    });
    return false;
  }
  return false;
});

injectButtonIfNeeded();
window.addEventListener("yt-navigate-finish", () => {
  document.getElementById(BUTTON_ID)?.remove();
  setTimeout(injectButtonIfNeeded, 400);
});

const observer = new MutationObserver(() => {
  if (!document.getElementById(BUTTON_ID)) {
    injectButtonIfNeeded();
  }
});
observer.observe(document.documentElement, { childList: true, subtree: true });

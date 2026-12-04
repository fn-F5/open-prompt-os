import type {
  BillingStatus,
  ComposerMode,
  PromptFramework,
  RefinePromptOutput,
  ReverseEngineerOutput,
  SavedPromptItem,
  VideoGeneratorTarget,
  VideoReverseEngineerOutput,
} from "@open-prompt-os/contracts";
import {
  ArrowDownToLine,
  Bookmark,
  Check,
  Clapperboard,
  Copy,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Library,
  LogIn,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Square,
  Wand2,
  Wrench,
} from "lucide-react";
import * as React from "react";
import {
  ExtensionApiError,
  type SessionUser,
  getApiBaseUrl,
  getBillingStatus,
  getSessionUser,
  listLibraryPrompts,
  runFixPrompt,
  runImageToPrompt,
  savePromptToLibrary,
  setApiBaseUrl,
  streamGeneratePrompt,
  streamVideoToPrompt,
} from "../lib/api.js";
import { compressImageDataUrl } from "../lib/image-compress.js";
import {
  DEFAULT_API_BASE_URL,
  type ExtensionMessage,
  PENDING_HANDOFF_STORAGE_KEY,
  type PendingHandoff,
  type SidePanelTab,
} from "../lib/messages.js";
import {
  VIDEO_EXPORT_DIALECTS,
  type VideoExportDialect,
  applySubjectRemix,
  formatVideoPromptForDialect,
} from "../lib/video-format.js";
import { MAX_VIDEO_CLIP_DURATION_SEC, parseYouTubeUrl } from "../lib/youtube.js";

const ENABLE_DEV_SERVER_SWITCHER =
  import.meta.env.DEV || import.meta.env.VITE_EXT_DEV_TOOLS === "1";

const GENERATOR_OPTIONS: ReadonlyArray<{ value: VideoGeneratorTarget; label: string }> = [
  { value: "veo", label: "Google Veo" },
  { value: "sora", label: "OpenAI Sora" },
  { value: "runway", label: "Runway Gen-4" },
  { value: "kling_wan", label: "Kling / Wan" },
  { value: "general", label: "General Video" },
];

async function queryActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  if (typeof chrome === "undefined" || !chrome.tabs?.query) return undefined;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

export function App() {
  const [activeTab, setActiveTab] = React.useState<SidePanelTab>("media");
  const [user, setUser] = React.useState<SessionUser | null>(null);
  const [billing, setBilling] = React.useState<BillingStatus | null>(null);
  const [apiBaseUrl, setApiBaseUrlState] = React.useState(DEFAULT_API_BASE_URL);
  const [showSettings, setShowSettings] = React.useState(false);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  // Media (Video/Image to Prompt) state
  const [mediaKind, setMediaKind] = React.useState<"video" | "image">("video");
  const [youtubeUrl, setYoutubeUrl] = React.useState("");
  const [startSec, setStartSec] = React.useState("0");
  const [endSec, setEndSec] = React.useState(String(MAX_VIDEO_CLIP_DURATION_SEC));
  const [targetGenerator, setTargetGenerator] = React.useState<VideoGeneratorTarget>("veo");
  const [focusNotes, setFocusNotes] = React.useState("");
  const [imageDataUrl, setImageDataUrl] = React.useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = React.useState<
    "image/png" | "image/jpeg" | "image/webp"
  >("image/png");
  const [imageTargetMode, setImageTargetMode] = React.useState<"image" | "video">("image");
  const [mediaRunning, setMediaRunning] = React.useState(false);
  const [mediaStage, setMediaStage] = React.useState<string | null>(null);
  const [mediaError, setMediaError] = React.useState<string | null>(null);
  const [authPromptReason, setAuthPromptReason] = React.useState<"signin" | "quota" | null>(null);
  const [waitingForSignIn, setWaitingForSignIn] = React.useState(false);
  const [videoResult, setVideoResult] = React.useState<VideoReverseEngineerOutput | null>(null);
  const [imageResult, setImageResult] = React.useState<ReverseEngineerOutput | null>(null);
  const [exportDialect, setExportDialect] = React.useState<VideoExportDialect>("original");
  const [remixSubject, setRemixSubject] = React.useState("");
  const mediaAbortRef = React.useRef<AbortController | null>(null);

  // Prompt Generator state
  const [genMode, setGenMode] = React.useState<ComposerMode>("text");
  const [genFramework, setGenFramework] = React.useState<PromptFramework>("costar");
  const [genInput, setGenInput] = React.useState("");
  const [genRunning, setGenRunning] = React.useState(false);
  const [genOutput, setGenOutput] = React.useState("");
  const [genError, setGenError] = React.useState<string | null>(null);
  const genAbortRef = React.useRef<AbortController | null>(null);

  // Fix My Prompt state
  const [fixOriginal, setFixOriginal] = React.useState("");
  const [fixFailedOutput, setFixFailedOutput] = React.useState("");
  const [fixRunning, setFixRunning] = React.useState(false);
  const [fixResult, setFixResult] = React.useState<RefinePromptOutput | null>(null);
  const [fixError, setFixError] = React.useState<string | null>(null);

  // Library state
  const [librarySearch, setLibrarySearch] = React.useState("");
  const [libraryItems, setLibraryItems] = React.useState<SavedPromptItem[]>([]);
  const [libraryLoading, setLibraryLoading] = React.useState(false);

  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const showToast = React.useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  const lastAuthRefreshRef = React.useRef(0);

  const refreshAuthAndQuota = React.useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastAuthRefreshRef.current < 1500) {
      return;
    }
    lastAuthRefreshRef.current = now;

    const sessionUser = await getSessionUser();
    setUser(sessionUser);
    if (sessionUser) {
      setAuthPromptReason(null);
      setWaitingForSignIn(false);
      const billingStatus = await getBillingStatus();
      setBilling(billingStatus);
    } else {
      setBilling(null);
    }
  }, []);

  const openSignInTab = React.useCallback(
    (path = "/") => {
      setWaitingForSignIn(true);
      void chrome.tabs?.create({ url: `${apiBaseUrl}${path}` });
    },
    [apiBaseUrl],
  );

  const syncFromActiveYouTubeTab = React.useCallback(async () => {
    const tab = await queryActiveTab();
    if (!tab?.id || !tab.url) return;
    const parsed = parseYouTubeUrl(tab.url);
    if (!parsed) return;

    try {
      const resp = (await chrome.tabs.sendMessage(tab.id, {
        type: "GET_YOUTUBE_STATE",
      } satisfies ExtensionMessage)) as
        | { ok: true; youtubeUrl: string; startOffsetSec: number; endOffsetSec: number }
        | undefined;
      if (resp?.ok) {
        setMediaKind("video");
        setYoutubeUrl(resp.youtubeUrl);
        setStartSec(String(resp.startOffsetSec));
        setEndSec(String(resp.endOffsetSec));
        showToast(`Synced YouTube clip (${resp.startOffsetSec}s–${resp.endOffsetSec}s)`);
        return;
      }
    } catch {
      // Content script may not be injected yet; fall back to tab URL
    }

    setMediaKind("video");
    setYoutubeUrl(parsed.canonicalUrl);
    setStartSec("0");
    setEndSec(String(MAX_VIDEO_CLIP_DURATION_SEC));
  }, [showToast]);

  const executeVideoExtraction = React.useCallback(
    async (override?: { url: string; start: number; end: number }) => {
      if (!user) {
        setAuthPromptReason("signin");
        setMediaError(null);
        return;
      }

      const urlToRun = (override?.url ?? youtubeUrl).trim();
      const parsed = parseYouTubeUrl(urlToRun);
      if (!parsed) {
        setMediaError("Paste a valid YouTube URL or click 'Sync YouTube Tab'.");
        return;
      }

      const startNum = Math.max(0, Math.floor(override?.start ?? (Number(startSec) || 0)));
      const rawEnd = Math.floor(
        override?.end ?? (Number(endSec) || startNum + MAX_VIDEO_CLIP_DURATION_SEC),
      );
      const endNum = Math.min(
        startNum + MAX_VIDEO_CLIP_DURATION_SEC,
        Math.max(startNum + 1, rawEnd),
      );

      mediaAbortRef.current?.abort();
      const controller = new AbortController();
      mediaAbortRef.current = controller;

      setMediaRunning(true);
      setMediaError(null);
      setMediaStage("Connecting to Open Prompt OS...");
      setVideoResult(null);
      setImageResult(null);

      try {
        const result = await streamVideoToPrompt(
          {
            youtubeUrl: parsed.canonicalUrl,
            startOffsetSec: startNum,
            endOffsetSec: endNum,
            targetGenerator,
            focusNotes,
          },
          {
            onStage: (msg) => setMediaStage(msg),
            signal: controller.signal,
          },
        );
        setVideoResult(result);
        setExportDialect("original");
        setRemixSubject("");
        void refreshAuthAndQuota();
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        if (err instanceof ExtensionApiError && err.code === "QUOTA_EXCEEDED") {
          setAuthPromptReason("quota");
          setMediaError(null);
        } else if (
          err instanceof ExtensionApiError &&
          (err.status === 401 || err.code === "UNAUTHORIZED")
        ) {
          setAuthPromptReason("signin");
          setMediaError(null);
        } else {
          setMediaError(err instanceof Error ? err.message : "Failed to extract video prompt.");
        }
      } finally {
        setMediaRunning(false);
        setMediaStage(null);
      }
    },
    [user, youtubeUrl, startSec, endSec, targetGenerator, focusNotes, refreshAuthAndQuota],
  );

  const executeImageExtraction = React.useCallback(
    async (override?: { dataUrl: string; mimeType: "image/png" | "image/jpeg" | "image/webp" }) => {
      if (!user) {
        setAuthPromptReason("signin");
        setMediaError(null);
        return;
      }
      const dataUrl = override?.dataUrl ?? imageDataUrl;
      const mime = override?.mimeType ?? imageMimeType;
      if (!dataUrl) {
        setMediaError("Drop an image or right-click any image on the web.");
        return;
      }

      setMediaRunning(true);
      setMediaError(null);
      setAuthPromptReason(null);
      setMediaStage("Analyzing lighting, optics & composition...");
      setImageResult(null);
      setVideoResult(null);

      try {
        const prepared = await compressImageDataUrl(dataUrl, mime);
        const result = await runImageToPrompt({
          imageDataUrl: prepared.dataUrl,
          mimeType: prepared.mimeType,
          targetMode: imageTargetMode,
          focusNotes,
        });
        setImageResult(result);
        void refreshAuthAndQuota();
      } catch (err) {
        if (err instanceof ExtensionApiError && err.code === "QUOTA_EXCEEDED") {
          setAuthPromptReason("quota");
          setMediaError(null);
        } else if (
          err instanceof ExtensionApiError &&
          (err.status === 401 || err.code === "UNAUTHORIZED")
        ) {
          setAuthPromptReason("signin");
          setMediaError(null);
        } else {
          setMediaError(err instanceof Error ? err.message : "Failed to extract image prompt.");
        }
      } finally {
        setMediaRunning(false);
        setMediaStage(null);
      }
    },
    [user, imageDataUrl, imageMimeType, imageTargetMode, focusNotes, refreshAuthAndQuota],
  );

  const applyHandoff = React.useCallback(
    (handoff: PendingHandoff) => {
      if (handoff.kind === "youtube") {
        setActiveTab("media");
        setMediaKind("video");
        setYoutubeUrl(handoff.youtubeUrl);
        setStartSec(String(handoff.startOffsetSec));
        setEndSec(String(handoff.endOffsetSec));
        if (handoff.autoRun) {
          void executeVideoExtraction({
            url: handoff.youtubeUrl,
            start: handoff.startOffsetSec,
            end: handoff.endOffsetSec,
          });
        }
      } else if (handoff.kind === "image") {
        setActiveTab("media");
        setMediaKind("image");
        setImageDataUrl(handoff.imageDataUrl);
        setImageMimeType(handoff.mimeType);
        if (handoff.autoRun) {
          void executeImageExtraction({
            dataUrl: handoff.imageDataUrl,
            mimeType: handoff.mimeType,
          });
        }
      } else if (handoff.kind === "fix") {
        setActiveTab("fix");
        setFixOriginal(handoff.promptText);
      }
    },
    [executeImageExtraction, executeVideoExtraction],
  );

  // Initial load: API URL, session, pending handoff, active YouTube tab
  React.useEffect(() => {
    void (async () => {
      const url = await getApiBaseUrl();
      setApiBaseUrlState(url);
      await refreshAuthAndQuota();

      if (typeof chrome !== "undefined" && chrome.storage?.session) {
        const stored = await chrome.storage.session.get(PENDING_HANDOFF_STORAGE_KEY);
        const handoff = stored[PENDING_HANDOFF_STORAGE_KEY] as PendingHandoff | undefined;
        if (handoff && Date.now() - handoff.createdAt < 60_000) {
          await chrome.storage.session.remove(PENDING_HANDOFF_STORAGE_KEY);
          applyHandoff(handoff);
          return;
        }
      }

      await syncFromActiveYouTubeTab();
    })();
  }, [applyHandoff, refreshAuthAndQuota, syncFromActiveYouTubeTab]);

  // Listen for live handoffs while side panel is already open
  React.useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;
    const listener = (message: ExtensionMessage) => {
      if (message.type === "PENDING_HANDOFF_UPDATED") {
        void chrome.storage.session?.remove(PENDING_HANDOFF_STORAGE_KEY);
        applyHandoff(message.payload);
      }
      return undefined;
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [applyHandoff]);

  // Auto-sync auth session whenever the user returns to the Side Panel or an openpromptos.com tab finishes loading
  React.useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshAuthAndQuota();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    const onTabUpdated = (
      _tabId: number,
      changeInfo: { status?: string },
      tab: chrome.tabs.Tab,
    ) => {
      if (changeInfo.status === "complete" && tab.url?.startsWith(apiBaseUrl)) {
        void refreshAuthAndQuota();
      }
    };
    if (typeof chrome !== "undefined" && chrome.tabs?.onUpdated) {
      chrome.tabs.onUpdated.addListener(onTabUpdated);
    }

    const onCookieChanged = (changeInfo: { cookie: { domain: string; name: string } }) => {
      const domain = changeInfo.cookie.domain.replace(/^\./, "").toLowerCase();
      const name = changeInfo.cookie.name.toLowerCase();
      if (apiBaseUrl.toLowerCase().includes(domain) && name.includes("session")) {
        void refreshAuthAndQuota(true);
      }
    };
    if (typeof chrome !== "undefined" && chrome.cookies?.onChanged) {
      chrome.cookies.onChanged.addListener(onCookieChanged);
    }

    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      if (typeof chrome !== "undefined" && chrome.tabs?.onUpdated) {
        chrome.tabs.onUpdated.removeListener(onTabUpdated);
      }
      if (typeof chrome !== "undefined" && chrome.cookies?.onChanged) {
        chrome.cookies.onChanged.removeListener(onCookieChanged);
      }
    };
  }, [apiBaseUrl, refreshAuthAndQuota]);

  // Gentle fallback poll only if cookies API is unavailable while waiting for sign-in
  React.useEffect(() => {
    if (!waitingForSignIn || user) return;
    if (typeof chrome !== "undefined" && chrome.cookies?.onChanged) return;
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      void refreshAuthAndQuota(true);
      if (ticks >= 12) {
        setWaitingForSignIn(false);
        window.clearInterval(timer);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [waitingForSignIn, user, refreshAuthAndQuota]);

  // Load Library when tab opens or search changes
  React.useEffect(() => {
    if (activeTab !== "library" || !user) return;
    let cancelled = false;
    setLibraryLoading(true);
    void listLibraryPrompts(librarySearch)
      .then((items) => {
        if (!cancelled) setLibraryItems(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (!cancelled) setLibraryItems([]);
      })
      .finally(() => {
        if (!cancelled) setLibraryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, librarySearch, user]);

  const handleCopy = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    showToast("Copied prompt to clipboard");
    window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  };

  const handleInsertIntoActiveTab = async (text: string) => {
    const tab = await queryActiveTab();
    if (!tab?.id) {
      await handleCopy(text, "fallback");
      return;
    }
    try {
      const resp = (await chrome.tabs.sendMessage(tab.id, {
        type: "INSERT_INTO_ACTIVE_TAB",
        payload: { text, mode: "replace" },
      } satisfies ExtensionMessage)) as { ok?: boolean } | undefined;
      if (resp?.ok) {
        showToast("Inserted prompt into active AI tool!");
        return;
      }
    } catch {
      // Tab is not an AI tool page
    }
    await handleCopy(text, "fallback");
    showToast("Copied! Open ChatGPT, Claude, Gemini, Veo or Sora to auto-insert.");
  };

  const handleCaptureFromActiveTab = async () => {
    const tab = await queryActiveTab();
    if (!tab?.id) return;
    try {
      const resp = (await chrome.tabs.sendMessage(tab.id, {
        type: "CAPTURE_ACTIVE_INPUT",
      } satisfies ExtensionMessage)) as { ok?: boolean; text?: string } | undefined;
      if (resp?.ok && resp.text) {
        setFixOriginal(resp.text);
        showToast("Captured prompt from active tab");
        return;
      }
    } catch {
      // Ignore
    }
    showToast("No prompt text found in active tab.");
  };

  const handleSaveToLibrary = async (params: {
    title: string;
    rawInput: string;
    compiledPrompt: string;
    mode: ComposerMode;
  }) => {
    if (!user) {
      showToast("Sign in on Open Prompt OS to save to your Library.");
      return;
    }
    try {
      await savePromptToLibrary(params);
      showToast("Saved to your Open Prompt OS Library!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save prompt.");
    }
  };

  const handleGenerate = async () => {
    if (!user) {
      setAuthPromptReason("signin");
      setGenError(null);
      return;
    }
    if (!genInput.trim()) {
      setGenError("Describe what you want the AI to produce.");
      return;
    }
    genAbortRef.current?.abort();
    const controller = new AbortController();
    genAbortRef.current = controller;

    setGenRunning(true);
    setGenError(null);
    setAuthPromptReason(null);
    setGenOutput("");

    try {
      const res = await streamGeneratePrompt(
        {
          rawInput: genInput.trim(),
          mode: genMode,
          framework: genFramework,
          modelId:
            genMode === "video" ? "google-video" : genMode === "image" ? "imagen-3" : "gpt-4.1",
        },
        {
          onChunk: (text) => setGenOutput(text),
          signal: controller.signal,
        },
      );
      setGenOutput(res.compiledPrompt);
      void refreshAuthAndQuota();
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      if (err instanceof ExtensionApiError && (err.status === 401 || err.code === "UNAUTHORIZED")) {
        setAuthPromptReason("signin");
        setGenError(null);
      } else if (err instanceof ExtensionApiError && err.code === "QUOTA_EXCEEDED") {
        setAuthPromptReason("quota");
        setGenError(null);
      } else {
        setGenError(err instanceof Error ? err.message : "Generation failed.");
      }
    } finally {
      setGenRunning(false);
    }
  };

  const handleFixPrompt = async () => {
    if (!user) {
      setAuthPromptReason("signin");
      setFixError(null);
      return;
    }
    if (!fixOriginal.trim()) {
      setFixError("Paste a prompt or click 'Grab from Active Tab'.");
      return;
    }
    setFixRunning(true);
    setFixError(null);
    setAuthPromptReason(null);
    setFixResult(null);

    try {
      const res = await runFixPrompt({
        originalPrompt: fixOriginal.trim(),
        failedOutput: fixFailedOutput.trim() || undefined,
      });
      setFixResult(res);
      void refreshAuthAndQuota();
    } catch (err) {
      if (err instanceof ExtensionApiError && (err.status === 401 || err.code === "UNAUTHORIZED")) {
        setAuthPromptReason("signin");
        setFixError(null);
      } else if (err instanceof ExtensionApiError && err.code === "QUOTA_EXCEEDED") {
        setAuthPromptReason("quota");
        setFixError(null);
      } else {
        setFixError(err instanceof Error ? err.message : "Could not optimize prompt.");
      }
    } finally {
      setFixRunning(false);
    }
  };

  const handleImageFileDrop = (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMediaError("Please choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setMediaError("Image must be under 12 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setMediaKind("image");
        setImageDataUrl(reader.result);
        setImageMimeType(file.type as "image/png" | "image/jpeg" | "image/webp");
        setMediaError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const displayedVideoPrompt = React.useMemo(() => {
    if (!videoResult) return "";
    const formatted = formatVideoPromptForDialect(videoResult, exportDialect);
    return applySubjectRemix(formatted, remixSubject);
  }, [videoResult, exportDialect, remixSubject]);

  return (
    <div className="min-h-screen flex flex-col bg-[#0e0f12] text-[#f3f4f6] text-xs">
      {/* Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 px-3 py-2.5 bg-[#13151a]/95 border-b border-white/10 backdrop-blur">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="./icons/logo.svg"
            alt="Open Prompt OS"
            className="h-6 w-6 rounded-lg shrink-0 shadow"
          />
          <div className="min-w-0">
            <div className="font-semibold text-sm tracking-tight truncate">Open Prompt OS</div>
            <div className="text-[10px] text-neutral-400 truncate">
              {user
                ? `${user.email} · ${billing ? `${billing.remainingDailyPrompts} left today` : (user.plan ?? "free")}`
                : "Guest mode · Zero training"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!user ? (
            <button
              type="button"
              onClick={() => openSignInTab("/")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-medium text-[11px] cursor-pointer"
            >
              <LogIn className="w-3 h-3" />
              <span>Sign In</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void refreshAuthAndQuota()}
            title="Refresh session & quota"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            title="Extension settings"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Settings Drawer */}
      {showSettings ? (
        <div className="px-3 py-2.5 bg-[#181b22] border-b border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
              Quick Links
            </span>
            <span className="text-[10px] text-emerald-400">Zero-training privacy</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void chrome.tabs?.create({ url: `${apiBaseUrl}/` })}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-neutral-200 cursor-pointer"
            >
              <span>Web Studio</span>
              <ExternalLink className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => void chrome.tabs?.create({ url: `${apiBaseUrl}/pricing` })}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-neutral-200 cursor-pointer"
            >
              <span>Plans &amp; Quota</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
          {ENABLE_DEV_SERVER_SWITCHER ? (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Developer API Server
              </span>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrlState(e.target.value)}
                  className="flex-1 rounded-lg px-2 py-1 text-xs bg-[#0e0f12] border border-white/10 text-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    void setApiBaseUrl(apiBaseUrl).then((saved) => {
                      setApiBaseUrlState(saved);
                      void refreshAuthAndQuota();
                      showToast(`Connected to ${saved}`);
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                >
                  Save
                </button>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void setApiBaseUrl(DEFAULT_API_BASE_URL).then((saved) => {
                      setApiBaseUrlState(saved);
                      void refreshAuthAndQuota();
                    })
                  }
                  className="text-[10px] px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
                >
                  Production (openpromptos.com)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void setApiBaseUrl("http://localhost:3001").then((saved) => {
                      setApiBaseUrlState(saved);
                      void refreshAuthAndQuota();
                    })
                  }
                  className="text-[10px] px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
                >
                  Local Dev (:3001)
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Primary Navigation Tabs */}
      <nav className="grid grid-cols-4 gap-1 p-2 bg-[#13151a] border-b border-white/10">
        {(
          [
            { id: "media", label: "Video/Img", icon: Clapperboard },
            { id: "generate", label: "Generator", icon: Sparkles },
            { id: "fix", label: "Fix Prompt", icon: Wrench },
            { id: "library", label: "Library", icon: Library },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
              activeTab === id
                ? "bg-orange-500/15 text-orange-400 border border-orange-500/40"
                : "text-neutral-400 hover:text-white hover:bg-white/5 border border-transparent"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-3 space-y-3">
        {authPromptReason ? (
          <div className="rounded-xl p-3 bg-orange-500/10 border border-orange-500/35 space-y-2">
            <div className="font-semibold text-orange-300">
              {authPromptReason === "quota" ? "Daily Free Limit Reached" : "Sign in to continue"}
            </div>
            <p className="text-[11px] text-neutral-300 leading-relaxed">
              {authPromptReason === "quota"
                ? "You've used all of today's free AI runs. Upgrade to Pro to unlock higher daily limits and keep creating."
                : "Sign in with your free Open Prompt OS account to extract prompts, generate, and save to your Library."}
            </p>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => openSignInTab(authPromptReason === "quota" ? "/pricing" : "/")}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold text-[11px] cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>
                  {authPromptReason === "quota" ? "Upgrade to Pro" : "Sign In on Open Prompt OS"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void refreshAuthAndQuota()}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-neutral-200 text-[11px] font-medium cursor-pointer"
              >
                Refresh
              </button>
            </div>
          </div>
        ) : null}
        {/* TAB 1: VIDEO / IMAGE TO PROMPT */}
        {activeTab === "media" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-white/5 p-0.5 border border-white/10">
                <button
                  type="button"
                  onClick={() => setMediaKind("video")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    mediaKind === "video"
                      ? "bg-orange-500 text-white"
                      : "text-neutral-400 hover:text-white"
                  }`}
                >
                  <Film className="w-3 h-3" />
                  <span>YouTube Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaKind("image")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    mediaKind === "image"
                      ? "bg-orange-500 text-white"
                      : "text-neutral-400 hover:text-white"
                  }`}
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>Image</span>
                </button>
              </div>

              {mediaKind === "video" ? (
                <button
                  type="button"
                  onClick={() => void syncFromActiveYouTubeTab()}
                  className="text-[11px] text-orange-400 hover:underline cursor-pointer"
                >
                  Sync YouTube Tab
                </button>
              ) : null}
            </div>

            {mediaKind === "video" ? (
              <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
                <div className="space-y-1">
                  <label
                    htmlFor="ext-yt-url"
                    className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400"
                  >
                    YouTube URL
                  </label>
                  <input
                    id="ext-yt-url"
                    type="url"
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="Paste any YouTube URL"
                    className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="ext-start"
                      className="text-[10px] font-semibold uppercase text-neutral-400"
                    >
                      Start (s)
                    </label>
                    <input
                      id="ext-start"
                      type="number"
                      min={0}
                      value={startSec}
                      onChange={(e) => setStartSec(e.target.value)}
                      className="w-full rounded-lg px-2 py-1 text-xs bg-[#0e0f12] border border-white/10"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="ext-end"
                      className="text-[10px] font-semibold uppercase text-neutral-400"
                    >
                      End (s)
                    </label>
                    <input
                      id="ext-end"
                      type="number"
                      min={1}
                      value={endSec}
                      onChange={(e) => setEndSec(e.target.value)}
                      className="w-full rounded-lg px-2 py-1 text-xs bg-[#0e0f12] border border-white/10"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="ext-tool"
                      className="text-[10px] font-semibold uppercase text-neutral-400"
                    >
                      AI Tool
                    </label>
                    <select
                      id="ext-tool"
                      value={targetGenerator}
                      onChange={(e) => setTargetGenerator(e.target.value as VideoGeneratorTarget)}
                      className="w-full rounded-lg px-1.5 py-1 text-xs bg-[#0e0f12] border border-white/10"
                    >
                      {GENERATOR_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="ext-notes"
                    className="text-[10px] font-semibold uppercase text-neutral-400"
                  >
                    What do you want to change? (Optional)
                  </label>
                  <input
                    id="ext-notes"
                    type="text"
                    value={focusNotes}
                    onChange={(e) => setFocusNotes(e.target.value)}
                    placeholder="e.g. Make the cat pink, change lighting to sunset"
                    className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500"
                  />
                </div>

                <div className="flex gap-2">
                  {mediaRunning ? (
                    <button
                      type="button"
                      onClick={() => mediaAbortRef.current?.abort()}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={mediaRunning}
                    onClick={() => void executeVideoExtraction()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold cursor-pointer"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>{mediaRunning ? "Analyzing Video..." : "Get Prompt from Video"}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleImageFileDrop(e.dataTransfer.files[0]);
                  }}
                  className="rounded-lg border border-dashed border-white/20 p-3 text-center space-y-2 bg-[#0e0f12]"
                >
                  {imageDataUrl ? (
                    <img
                      src={imageDataUrl}
                      alt="Selected reference"
                      className="max-h-36 mx-auto rounded-lg object-contain"
                    />
                  ) : (
                    <p className="text-[11px] text-neutral-400">
                      Right-click any image on the web → <strong>Get Prompt from Image</strong>, or
                      drop PNG/JPEG/WebP here.
                    </p>
                  )}
                  <label className="inline-block px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white text-[11px] font-medium cursor-pointer">
                    Choose Image
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleImageFileDrop(e.target.files?.[0])}
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase text-neutral-400">
                    Output Type
                  </span>
                  <div className="inline-flex rounded-lg bg-[#0e0f12] p-0.5 border border-white/10">
                    {(["image", "video"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setImageTargetMode(m)}
                        className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                          imageTargetMode === m
                            ? "bg-orange-500 text-white font-medium"
                            : "text-neutral-400"
                        }`}
                      >
                        {m === "image" ? "Image Prompt" : "Video Motion"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="ext-image-notes"
                    className="text-[10px] font-semibold uppercase text-neutral-400"
                  >
                    What do you want to change? (Optional)
                  </label>
                  <input
                    id="ext-image-notes"
                    type="text"
                    value={focusNotes}
                    onChange={(e) => setFocusNotes(e.target.value)}
                    placeholder="e.g. Make the cat pink, change background to sunset beach"
                    className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500"
                  />
                </div>

                <button
                  type="button"
                  disabled={mediaRunning || !imageDataUrl}
                  onClick={() => void executeImageExtraction()}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{mediaRunning ? "Analyzing Image..." : "Get Prompt from Image"}</span>
                </button>
              </div>
            )}

            {mediaStage ? (
              <div className="rounded-lg p-2.5 bg-orange-500/10 border border-orange-500/30 text-orange-300 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-orange-400 animate-ping" />
                <span>{mediaStage}</span>
              </div>
            ) : null}

            {mediaError ? (
              <div className="rounded-lg p-2.5 bg-red-500/10 border border-red-500/30 text-red-300">
                {mediaError}
              </div>
            ) : null}

            {/* Video Result */}
            {videoResult ? (
              <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
                <div className="flex flex-wrap gap-1">
                  {VIDEO_EXPORT_DIALECTS.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setExportDialect(d.value)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium cursor-pointer ${
                        exportDialect === d.value
                          ? "bg-orange-500 text-white"
                          : "bg-white/5 text-neutral-300 hover:bg-white/10"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={remixSubject}
                  onChange={(e) => setRemixSubject(e.target.value)}
                  placeholder="Swap subject (optional, e.g. golden retriever)"
                  className="w-full rounded-lg px-2 py-1 text-[11px] bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500"
                />

                <pre className="whitespace-pre-wrap break-words rounded-lg p-2.5 bg-[#0e0f12] border border-white/10 text-[11px] leading-relaxed max-h-64 overflow-y-auto text-neutral-100">
                  {displayedVideoPrompt}
                </pre>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(displayedVideoPrompt, "video")}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                  >
                    {copiedKey === "video" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === "video" ? "Copied" : "Copy"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInsertIntoActiveTab(displayedVideoPrompt)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-medium cursor-pointer"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>Insert in Tab</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleSaveToLibrary({
                        title: `Video Prompt (${videoResult.overview.aspectRatio})`,
                        rawInput: youtubeUrl,
                        compiledPrompt: displayedVideoPrompt,
                        mode: "video",
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200 cursor-pointer"
                    title="Save to Library"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : null}

            {/* Image Result */}
            {imageResult ? (
              <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-orange-400">
                  Ready-to-Paste Prompt
                </div>
                <pre className="whitespace-pre-wrap break-words rounded-lg p-2.5 bg-[#0e0f12] border border-white/10 text-[11px] leading-relaxed max-h-64 overflow-y-auto text-neutral-100">
                  {imageResult.reconstructedPrompt}
                </pre>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(imageResult.reconstructedPrompt, "image")}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                  >
                    {copiedKey === "image" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === "image" ? "Copied" : "Copy"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInsertIntoActiveTab(imageResult.reconstructedPrompt)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-medium cursor-pointer"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>Insert in Tab</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleSaveToLibrary({
                        title: "Image to Prompt",
                        rawInput: focusNotes || "Reference image",
                        compiledPrompt: imageResult.reconstructedPrompt,
                        mode: imageTargetMode,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200 cursor-pointer"
                    title="Save to Library"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 2: PROMPT GENERATOR */}
        {activeTab === "generate" ? (
          <div className="space-y-3">
            <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor="ext-gen-mode"
                    className="text-[10px] font-semibold uppercase text-neutral-400"
                  >
                    Mode
                  </label>
                  <select
                    id="ext-gen-mode"
                    value={genMode}
                    onChange={(e) => setGenMode(e.target.value as ComposerMode)}
                    className="w-full rounded-lg px-2 py-1 text-xs bg-[#0e0f12] border border-white/10"
                  >
                    <option value="text">Text / Work</option>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="ext-gen-fw"
                    className="text-[10px] font-semibold uppercase text-neutral-400"
                  >
                    Framework
                  </label>
                  <select
                    id="ext-gen-fw"
                    value={genFramework}
                    onChange={(e) => setGenFramework(e.target.value as PromptFramework)}
                    className="w-full rounded-lg px-2 py-1 text-xs bg-[#0e0f12] border border-white/10"
                  >
                    <option value="costar">CO-STAR</option>
                    <option value="rise">RISE</option>
                    <option value="care">CARE</option>
                    <option value="cot">Chain-of-Thought</option>
                  </select>
                </div>
              </div>

              <textarea
                rows={4}
                value={genInput}
                onChange={(e) => setGenInput(e.target.value)}
                placeholder="Describe your idea in plain English..."
                className="w-full rounded-lg p-2.5 text-xs bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500 resize-y"
              />

              <button
                type="button"
                disabled={genRunning}
                onClick={() => void handleGenerate()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{genRunning ? "Generating..." : "Generate Prompt"}</span>
              </button>
            </div>

            {genError ? (
              <div className="rounded-lg p-2.5 bg-red-500/10 border border-red-500/30 text-red-300">
                {genError}
              </div>
            ) : null}

            {genOutput ? (
              <div className="space-y-2 rounded-xl p-3 bg-[#151820] border border-white/10">
                <pre className="whitespace-pre-wrap break-words rounded-lg p-2.5 bg-[#0e0f12] border border-white/10 text-[11px] leading-relaxed max-h-64 overflow-y-auto text-neutral-100">
                  {genOutput}
                </pre>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(genOutput, "gen")}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInsertIntoActiveTab(genOutput)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-medium cursor-pointer"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>Insert in Tab</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleSaveToLibrary({
                        title: genInput.slice(0, 60) || "Generated Prompt",
                        rawInput: genInput,
                        compiledPrompt: genOutput,
                        mode: genMode,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200 cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 3: FIX MY PROMPT (PROMPT AUTOPSY) */}
        {activeTab === "fix" ? (
          <div className="space-y-3">
            <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">
                  Original Prompt
                </span>
                <button
                  type="button"
                  onClick={() => void handleCaptureFromActiveTab()}
                  className="text-[11px] text-orange-400 hover:underline cursor-pointer"
                >
                  Grab from Active Tab
                </button>
              </div>
              <textarea
                rows={4}
                value={fixOriginal}
                onChange={(e) => setFixOriginal(e.target.value)}
                placeholder="Paste your rough prompt or grab it from ChatGPT / Claude / Gemini..."
                className="w-full rounded-lg p-2.5 text-xs bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500 resize-y"
              />

              <div className="space-y-1">
                <label
                  htmlFor="ext-failed-output"
                  className="text-[10px] font-semibold uppercase text-neutral-400"
                >
                  Failed AI Reply (Optional — enables Prompt Autopsy)
                </label>
                <textarea
                  id="ext-failed-output"
                  rows={2}
                  value={fixFailedOutput}
                  onChange={(e) => setFixFailedOutput(e.target.value)}
                  placeholder="Paste the bad AI answer if you want root-cause debugging..."
                  className="w-full rounded-lg p-2 text-xs bg-[#0e0f12] border border-white/10 text-white placeholder:text-neutral-500 resize-y"
                />
              </div>

              <button
                type="button"
                disabled={fixRunning}
                onClick={() => void handleFixPrompt()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{fixRunning ? "Fixing Prompt..." : "Fix My Prompt"}</span>
              </button>
            </div>

            {fixError ? (
              <div className="rounded-lg p-2.5 bg-red-500/10 border border-red-500/30 text-red-300">
                {fixError}
              </div>
            ) : null}

            {fixResult ? (
              <div className="space-y-2.5 rounded-xl p-3 bg-[#151820] border border-white/10">
                {fixResult.findings.length > 0 ? (
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase text-amber-400">
                      Issues Fixed ({fixResult.findings.length})
                    </div>
                    <ul className="space-y-1 text-[11px] text-neutral-300">
                      {fixResult.findings.slice(0, 4).map((f) => (
                        <li key={`${f.category}-${f.title}`} className="rounded bg-white/5 p-1.5">
                          <strong className="text-white">{f.title}:</strong> {f.recommendation}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <pre className="whitespace-pre-wrap break-words rounded-lg p-2.5 bg-[#0e0f12] border border-white/10 text-[11px] leading-relaxed max-h-56 overflow-y-auto text-neutral-100">
                  {fixResult.optimizedPrompt}
                </pre>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(fixResult.optimizedPrompt, "fix")}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInsertIntoActiveTab(fixResult.optimizedPrompt)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-medium cursor-pointer"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>Replace in Tab</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 4: LIBRARY */}
        {activeTab === "library" ? (
          <div className="space-y-3">
            {!user ? (
              <div className="rounded-xl p-5 bg-[#151820] border border-white/10 text-center space-y-2.5">
                <div className="font-semibold text-sm">Sign in to access your Library</div>
                <p className="text-neutral-400">
                  Insert your saved prompts into ChatGPT, Claude, Gemini, Veo, or Sora in one click.
                </p>
                <button
                  type="button"
                  onClick={() => openSignInTab("/")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in on Open Prompt OS</span>
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={librarySearch}
                    onChange={(e) => setLibrarySearch(e.target.value)}
                    placeholder="Search saved prompts..."
                    className="w-full rounded-lg pl-8 pr-2.5 py-1.5 text-xs bg-[#151820] border border-white/10 text-white placeholder:text-neutral-500"
                  />
                </div>

                {libraryLoading ? (
                  <div className="text-center py-6 text-neutral-400">Loading library...</div>
                ) : libraryItems.length === 0 ? (
                  <div className="text-center py-6 text-neutral-400">No saved prompts yet.</div>
                ) : (
                  <div className="space-y-2">
                    {libraryItems.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl p-2.5 bg-[#151820] border border-white/10 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">{item.title}</span>
                          <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] uppercase text-neutral-300 shrink-0">
                            {item.mode}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-400 line-clamp-3">
                          {item.compiledPrompt}
                        </p>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(item.compiledPrompt, item.id)}
                            className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded-md bg-white/10 hover:bg-white/20 text-white text-[11px] cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleInsertIntoActiveTab(item.compiledPrompt)}
                            className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-medium cursor-pointer"
                          >
                            <ArrowDownToLine className="w-3 h-3" />
                            <span>Insert</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </main>

      {/* Toast */}
      {toastMsg ? (
        <div className="fixed bottom-3 left-3 right-3 z-30 rounded-lg px-3 py-2 bg-neutral-900/95 border border-orange-500/40 text-orange-200 text-[11px] font-medium shadow-lg text-center">
          {toastMsg}
        </div>
      ) : null}
    </div>
  );
}

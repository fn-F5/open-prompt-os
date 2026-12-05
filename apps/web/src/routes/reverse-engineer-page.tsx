import {
  type ReverseEngineerImageMime,
  type ReverseEngineerOutput,
  VIDEO_REVERSE_ENGINEER_LIMITS,
  type VideoGeneratorTarget,
  type VideoReverseEngineerMime,
  type VideoReverseEngineerOutput,
} from "@open-prompt-os/contracts";
import { parsePublicVideoUrl } from "@open-prompt-os/core";
import { Badge, Button, Tabs, Textarea, toast } from "@open-prompt-os/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Film,
  ImagePlus,
  Link2,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import * as React from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AuthGate } from "../components/auth/auth-gate.js";
import { SanitizedPromptRenderer } from "../components/output/output-card.js";
import { SeoHead } from "../components/seo/seo-head.js";
import { HOME_AEO_FAQS } from "../content/docs-catalog.js";
import { useAuthSession } from "../hooks/use-auth-session.js";
import { useCardHoverAnimation } from "../hooks/use-card-parallax.js";
import { getFirstTouchAttribution, toFirstTouchEventProperties } from "../lib/acquisition.js";
import { copyTextToClipboard } from "../lib/dispatch.js";
import { OrpcClientError, orpcClient } from "../lib/orpc.js";
import { capturePostHogEvent } from "../lib/posthog.js";
import { queryKeys } from "../lib/query-client.js";
import { STATIC_ROUTE_SEO } from "../lib/seo.js";
import { trackEvent } from "../lib/telemetry.js";
import {
  VIDEO_EXPORT_DIALECT_OPTIONS,
  type VideoExportDialect,
  formatVideoPromptForDialect,
} from "../lib/video-prompt-export.js";
import { extractShotThumbnails, parseTimecodeToSeconds } from "../lib/video-thumbnails.js";
import { openAuthDialog } from "../state/auth-dialog-store.js";
import { composerActions } from "../state/composer-store.js";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TRIM_START_FALLBACK = 3600;
const DRAG_LEAVE_COYOTE_MS = 150;
const MAX_THUMBNAIL_DATA_URL_LENGTH = 150_000;
const SAFE_DATA_URL_REGEX = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const ALLOWED_IMAGE_MIMES = new Set<ReverseEngineerImageMime>([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const ALLOWED_VIDEO_MIMES = new Set<VideoReverseEngineerMime>([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

const GENERATOR_OPTIONS: ReadonlyArray<{
  readonly id: VideoGeneratorTarget;
  readonly label: string;
}> = [
  { id: "veo", label: "Google Veo (Single-take + Audio)" },
  { id: "sora", label: "OpenAI Sora (Physics + Temporal)" },
  { id: "runway", label: "Runway Gen (Camera Controls)" },
  { id: "kling_wan", label: "Kling / Alibaba Wan" },
  { id: "general", label: "General Cinema Spec" },
];

const REMIX_PRESETS: ReadonlyArray<{ readonly label: string; readonly instruction: string }> = [
  {
    label: "Matte black product",
    instruction: "a matte black minimalist espresso machine on dark honed stone",
  },
  {
    label: "Cyberpunk rain neon",
    instruction: "a rain-soaked Tokyo alley at midnight with cyan and magenta neon reflections",
  },
  {
    label: "Golden-hour editorial",
    instruction: "a warm golden-hour Mediterranean terrace with linen textures and soft rim light",
  },
];

function isAllowedImageMime(type: string): type is ReverseEngineerImageMime {
  return ALLOWED_IMAGE_MIMES.has(type as ReverseEngineerImageMime);
}

function isAllowedVideoMime(type: string): type is VideoReverseEngineerMime {
  return ALLOWED_VIDEO_MIMES.has(type as VideoReverseEngineerMime);
}

async function createThumbnailDataUrl(dataUrl: string): Promise<string | undefined> {
  if (dataUrl.length <= 120_000 && SAFE_DATA_URL_REGEX.test(dataUrl)) {
    return dataUrl;
  }
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return undefined;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 360;
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const thumb = canvas.toDataURL("image/jpeg", 0.72);
        resolve(
          thumb.length <= MAX_THUMBNAIL_DATA_URL_LENGTH && SAFE_DATA_URL_REGEX.test(thumb)
            ? thumb
            : undefined,
        );
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = dataUrl;
  });
}

export function ReverseEngineerPage({
  dedicatedVideoRoute = false,
}: {
  readonly dedicatedVideoRoute?: boolean;
} = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const animateCard = useCardHoverAnimation();
  const { isAuthenticated } = useAuthSession();

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const requestSeqRef = React.useRef(0);
  const dragLeaveTimerRef = React.useRef<number | null>(null);
  const hasTrackedLandingRef = React.useRef(false);

  const requireAuth = () => {
    if (!isAuthenticated) {
      openAuthDialog({ reason: "action_required", intendedRoute: location.pathname });
      return false;
    }
    return true;
  };

  React.useEffect(() => {
    if (hasTrackedLandingRef.current) {
      return;
    }
    hasTrackedLandingRef.current = true;
    const firstTouch = getFirstTouchAttribution();
    trackEvent("landing_page_loaded");
    capturePostHogEvent(
      "landing_page_loaded",
      firstTouch ? toFirstTouchEventProperties(firstTouch) : undefined,
    );
  }, []);

  const billingQuery = useQuery({
    queryKey: queryKeys.billing.status(),
    queryFn: () => orpcClient.billing.status(),
    enabled: isAuthenticated,
  });

  const tier = !isAuthenticated
    ? "guest"
    : billingQuery.data?.plan === "pro"
      ? "pro"
      : billingQuery.data?.plan === "team"
        ? "team"
        : "free";
  const limits = VIDEO_REVERSE_ENGINEER_LIMITS[tier];
  const maxMb = Math.round(limits.maxBytes / (1024 * 1024));

  const [selectedVideo, setSelectedVideo] = React.useState<{
    file: File;
    previewUrl: string;
    durationSec?: number;
  } | null>(null);

  const [selectedImage, setSelectedImage] = React.useState<{
    name: string;
    mimeType: ReverseEngineerImageMime;
    base64: string;
    previewUrl: string;
    thumbnailDataUrl?: string;
  } | null>(null);

  const [youtubeUrl, setYoutubeUrl] = React.useState("");
  const [startOffsetSec, setStartOffsetSec] = React.useState("0");
  const [endOffsetSec, setEndOffsetSec] = React.useState(String(limits.maxDurationSec));
  const [targetGenerator, setTargetGenerator] = React.useState<VideoGeneratorTarget>("veo");
  const [imageTargetMode, setImageTargetMode] = React.useState<"image" | "video">("image");
  const [focusNotes, setFocusNotes] = React.useState("");

  const [isDragging, setIsDragging] = React.useState(false);
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [stageMessage, setStageMessage] = React.useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [impactPulse, setImpactPulse] = React.useState(false);

  const [videoResult, setVideoResult] = React.useState<VideoReverseEngineerOutput | null>(null);
  const [imageResult, setImageResult] = React.useState<ReverseEngineerOutput | null>(null);
  const [shotThumbnails, setShotThumbnails] = React.useState<Record<number, string>>({});
  const [expandedShots, setExpandedShots] = React.useState<Record<number, boolean>>({ 1: true });
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [savedPromptKey, setSavedPromptKey] = React.useState<string | null>(null);
  const [exportDialect, setExportDialect] = React.useState<VideoExportDialect>("original");
  const [remixSubject, setRemixSubject] = React.useState("");

  const activeMediaKind: "video" | "image" = selectedImage ? "image" : "video";

  const knownUploadDuration =
    selectedVideo?.durationSec !== undefined &&
    Number.isFinite(selectedVideo.durationSec) &&
    selectedVideo.durationSec > 0
      ? selectedVideo.durationSec
      : undefined;
  const parsedStartNum = Number.parseFloat(startOffsetSec);
  const parsedStart = Number.isFinite(parsedStartNum) && parsedStartNum >= 0 ? parsedStartNum : 0;
  const maxAllowedStart =
    knownUploadDuration !== undefined
      ? Math.max(0, Math.floor(knownUploadDuration) - 1)
      : MAX_TRIM_START_FALLBACK;
  const maxAllowedEnd =
    knownUploadDuration !== undefined
      ? Math.min(Math.ceil(knownUploadDuration), parsedStart + limits.maxDurationSec)
      : parsedStart + limits.maxDurationSec;

  React.useEffect(() => {
    return () => {
      if (selectedVideo?.previewUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(selectedVideo.previewUrl);
      }
    };
  }, [selectedVideo]);

  React.useEffect(() => {
    return () => {
      if (dragLeaveTimerRef.current !== null) {
        window.clearTimeout(dragLeaveTimerRef.current);
      }
      if (impactTimerRef.current !== null) {
        window.clearTimeout(impactTimerRef.current);
      }
    };
  }, []);

  const impactTimerRef = React.useRef<number | null>(null);
  const triggerImpactFrame = () => {
    setImpactPulse(true);
    if (impactTimerRef.current !== null) {
      window.clearTimeout(impactTimerRef.current);
    }
    impactTimerRef.current = window.setTimeout(() => {
      impactTimerRef.current = null;
      setImpactPulse(false);
    }, 320);
  };

  const videoMutation = useMutation({
    mutationFn: async (focusNotesOverride?: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqSeq = ++requestSeqRef.current;
      const effectiveFocusNotes = (focusNotesOverride ?? focusNotes).trim() || undefined;
      const parsedStartVal = Number.parseFloat(startOffsetSec);
      const start = Number.isFinite(parsedStartVal) ? Math.max(0, parsedStartVal) : 0;
      const maxWindowEnd = start + limits.maxDurationSec;
      const durationCap = selectedVideo?.durationSec ? selectedVideo.durationSec : undefined;
      const defaultEnd =
        durationCap !== undefined ? Math.min(durationCap, maxWindowEnd) : maxWindowEnd;
      const parsedEnd = Number.parseFloat(endOffsetSec);
      const rawEnd = Number.isFinite(parsedEnd) ? parsedEnd : defaultEnd;
      const end =
        durationCap !== undefined
          ? Math.min(rawEnd, maxWindowEnd, durationCap)
          : Math.min(rawEnd, maxWindowEnd);

      if (selectedVideo) {
        return {
          reqSeq,
          output: await orpcClient.prompts.reverseEngineerVideo(
            {
              sourceType: "upload",
              file: selectedVideo.file,
              durationSeconds: selectedVideo.durationSec,
              startOffsetSec: start,
              endOffsetSec: end,
              targetGenerator,
              focusNotes: effectiveFocusNotes,
            },
            {
              signal: controller.signal,
              onStage: (_stage, msg) => setStageMessage(msg),
            },
          ),
          uploadedFile: selectedVideo.file,
          trimStartSec: start,
        };
      }

      return {
        reqSeq,
        output: await orpcClient.prompts.reverseEngineerVideo(
          {
            sourceType: "youtube",
            youtubeUrl: youtubeUrl.trim(),
            startOffsetSec: start,
            endOffsetSec: end,
            targetGenerator,
            focusNotes: effectiveFocusNotes,
          },
          {
            signal: controller.signal,
            onStage: (_stage, msg) => setStageMessage(msg),
          },
        ),
        uploadedFile: null,
        trimStartSec: start,
      };
    },
    onSuccess: ({ reqSeq, output, uploadedFile, trimStartSec }) => {
      if (reqSeq !== requestSeqRef.current) return;
      setStageMessage(null);
      setImageResult(null);
      setVideoResult(output);
      setExportDialect("original");
      setExpandedShots({ 1: true });
      setShotThumbnails({});
      triggerImpactFrame();
      qc.invalidateQueries({ queryKey: queryKeys.billing.status() });
      if (uploadedFile && output.shots.length > 0) {
        const rawTimestamps = output.shots.map((s) => parseTimecodeToSeconds(s.startTime));
        const maxRaw = rawTimestamps.reduce((acc, t) => Math.max(acc, t), 0);
        const timestamps =
          trimStartSec > 0 && maxRaw < trimStartSec
            ? rawTimestamps.map((t) => t + trimStartSec)
            : rawTimestamps;
        void extractShotThumbnails(uploadedFile, timestamps).then((thumbs) => {
          if (reqSeq === requestSeqRef.current) {
            setShotThumbnails(thumbs);
          }
        });
      }
    },
    onError: (err) => {
      setStageMessage(null);
      if (err instanceof OrpcClientError && err.code === "QUOTA_EXCEEDED") {
        setValidationError(null);
        openAuthDialog({ reason: "quota_limit" });
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setValidationError(err instanceof Error ? err.message : "Video reverse engineering failed.");
    },
  });

  const imageMutation = useMutation({
    mutationFn: async () => {
      if (!selectedImage) {
        throw new Error("Upload a reference image before running analysis.");
      }
      const reqSeq = ++requestSeqRef.current;
      const output = await orpcClient.prompts.reverseEngineer({
        imageBase64: selectedImage.base64,
        mimeType: selectedImage.mimeType,
        targetMode: imageTargetMode,
        focusNotes: focusNotes.trim() || undefined,
        previewImageDataUrl: selectedImage.thumbnailDataUrl,
      });
      return { reqSeq, output };
    },
    onSuccess: ({ reqSeq, output }) => {
      if (reqSeq !== requestSeqRef.current) return;
      setVideoResult(null);
      setImageResult(output);
      triggerImpactFrame();
      qc.invalidateQueries({ queryKey: queryKeys.billing.status() });
      toast({
        title: "Reference image reverse-engineered",
        description: `Extracted 6 visual axes in ${output.latencyMs}ms.`,
      });
    },
    onError: (err) => {
      if (err instanceof OrpcClientError && err.code === "QUOTA_EXCEEDED") {
        setValidationError(null);
        openAuthDialog({ reason: "quota_limit" });
        return;
      }
      setValidationError(err instanceof Error ? err.message : "Failed to reverse engineer image.");
    },
  });

  const isAnalyzing = videoMutation.isPending || imageMutation.isPending;

  React.useEffect(() => {
    if (!isAnalyzing) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  const activeExportPrompt = React.useMemo(
    () => (videoResult ? formatVideoPromptForDialect(videoResult, exportDialect) : ""),
    [videoResult, exportDialect],
  );

  const currentSaveKey = videoResult
    ? `${videoResult.requestId}:${exportDialect}:${activeExportPrompt}`
    : null;
  const isSaved = Boolean(currentSaveKey && savedPromptKey === currentSaveKey);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!videoResult) throw new Error("No video prompt to save.");
      const key = `${videoResult.requestId}:${exportDialect}:${activeExportPrompt}`;
      const rawInput =
        focusNotes.trim() ||
        youtubeUrl.trim() ||
        selectedVideo?.file.name ||
        "Reverse-Engineered Video Prompt";
      const targetTag = exportDialect === "original" ? videoResult.targetGenerator : exportDialect;
      await orpcClient.prompts.save({
        title: rawInput.slice(0, 80),
        rawInput: rawInput.slice(0, 8000),
        compiledPrompt: activeExportPrompt.trim().slice(0, 16000),
        mode: "video",
        framework: "costar",
        modelId: videoResult.suggestedDraft.modelId || "google-video",
        category: "Motion",
        tags: ["video", "reverse-engineer", targetTag],
      });
      return key;
    },
    onSuccess: (key) => {
      setSavedPromptKey(key);
      trackEvent("prompt_saved", { mode: "video" });
      qc.invalidateQueries({ queryKey: queryKeys.prompts.all });
      toast({
        title: "Saved to My Library",
        description: "Your reverse-engineered video prompt is saved in your workspace.",
      });
    },
    onError: (err) => {
      toast({
        title: "Could not save prompt",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    },
  });

  const handleMediaFile = (file: File | undefined) => {
    if (!file) return;
    setValidationError(null);

    if (isAllowedVideoMime(file.type)) {
      if (file.size > limits.maxBytes) {
        setValidationError(`Video exceeds the ${maxMb} MB limit for your current plan.`);
        return;
      }
      const previewUrl =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : "";
      setSelectedImage(null);
      setYoutubeUrl("");
      setSelectedVideo({ file, previewUrl });
      return;
    }

    if (isAllowedImageMime(file.type)) {
      if (file.size > MAX_IMAGE_BYTES) {
        setValidationError("Image exceeds the 4 MB maximum file size.");
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = typeof reader.result === "string" ? reader.result : "";
        const commaIndex = dataUrl.indexOf(",");
        if (commaIndex === -1) {
          setValidationError("Could not read image file.");
          return;
        }
        const base64 = dataUrl.slice(commaIndex + 1);
        const thumbnailDataUrl = await createThumbnailDataUrl(dataUrl);
        setSelectedVideo(null);
        setYoutubeUrl("");
        setSelectedImage({
          name: file.name,
          mimeType: file.type as ReverseEngineerImageMime,
          base64,
          previewUrl: dataUrl,
          thumbnailDataUrl,
        });
      };
      reader.readAsDataURL(file);
      return;
    }

    setValidationError(
      "Unsupported file format. Drop an MP4, WebM, or MOV video, or a PNG, JPEG, or WebP image.",
    );
  };

  const handleClearMedia = () => {
    setSelectedVideo(null);
    setSelectedImage(null);
    setValidationError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleRun = () => {
    if (activeMediaKind === "image") {
      if (!selectedImage) {
        setValidationError("Upload a reference image first.");
        return;
      }
      setValidationError(null);
      imageMutation.mutate();
      return;
    }

    const start = Number.parseFloat(startOffsetSec);
    const end = endOffsetSec.trim() ? Number.parseFloat(endOffsetSec) : undefined;

    if (!Number.isFinite(start) || start < 0) {
      setValidationError("Start time must be 0 or greater.");
      return;
    }
    if (end !== undefined && (!Number.isFinite(end) || end <= start)) {
      setValidationError("End time must be greater than start time.");
      return;
    }
    if (end !== undefined && end - start > limits.maxDurationSec) {
      setValidationError(
        `Selected segment exceeds the ${limits.maxDurationSec}s limit. Trim Start/End within ${limits.maxDurationSec}s.`,
      );
      return;
    }

    if (selectedVideo) {
      if (selectedVideo.durationSec !== undefined) {
        if (start >= selectedVideo.durationSec) {
          setValidationError(
            `Start time must be less than the video duration (${selectedVideo.durationSec}s).`,
          );
          return;
        }
        if (end !== undefined && end > Math.ceil(selectedVideo.durationSec)) {
          setValidationError(
            `End time cannot exceed the video duration (${selectedVideo.durationSec}s).`,
          );
          return;
        }
      }
      const effectiveEnd = end ?? selectedVideo.durationSec;
      if (effectiveEnd !== undefined && effectiveEnd - start > limits.maxDurationSec) {
        setValidationError(
          `Selected segment exceeds the ${limits.maxDurationSec}s limit. Trim Start/End within ${limits.maxDurationSec}s.`,
        );
        return;
      }
    } else if (youtubeUrl.trim()) {
      const check = parsePublicVideoUrl(youtubeUrl);
      if (!check.ok) {
        setValidationError(check.message);
        return;
      }
      const effectiveEnd = end ?? start + limits.maxDurationSec;
      if (effectiveEnd - start > limits.maxDurationSec) {
        setValidationError(
          `Selected YouTube segment exceeds the ${limits.maxDurationSec}s limit. Trim Start/End within ${limits.maxDurationSec}s.`,
        );
        return;
      }
    } else {
      setValidationError(
        "Upload an MP4, WebM, or MOV clip, drop a reference image, or paste a public YouTube link first.",
      );
      return;
    }

    setValidationError(null);
    setStageMessage("Connecting to video analyzer...");
    videoMutation.mutate(undefined);
  };

  const handleRemix = (subjectOverride?: string) => {
    const targetSubject = (subjectOverride ?? remixSubject).trim();
    if (!targetSubject) {
      setValidationError("Describe the subject or setting you want to swap in.");
      return;
    }
    const nextNotes = `Keep the exact camera movement, shot timing, lens optics, lighting geometry, and transitions, but replace the subject/setting with: ${targetSubject}`;
    setRemixSubject(targetSubject);
    setFocusNotes(nextNotes);
    setValidationError(null);
    setStageMessage("Remixing cinematography with your new subject...");
    videoMutation.mutate(nextNotes);
  };

  const sharePromptMutation = useMutation({
    mutationFn: async (params: {
      title: string;
      rawInput: string;
      compiledPrompt: string;
      mode: "image" | "video";
      modelId: string;
    }) => {
      const saved = await orpcClient.prompts.save({
        title: params.title.slice(0, 120),
        rawInput: params.rawInput.slice(0, 8000),
        compiledPrompt: params.compiledPrompt.slice(0, 16000),
        mode: params.mode,
        framework: "costar",
        modelId: params.modelId,
        category: "Video/Image to Prompt",
        tags: [params.mode, "shared"],
      });
      return orpcClient.prompts.share({ id: saved.id });
    },
    onSuccess: async (res) => {
      await copyTextToClipboard(res.shareUrl);
      qc.invalidateQueries({ queryKey: queryKeys.prompts.all });
      toast({
        title: "Share link copied!",
        description: "Anyone with this link can view the prompt and try Open Prompt OS.",
      });
    },
    onError: (err) => {
      toast({
        title: "Could not create share link",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    },
  });

  const handleShareResult = (params: {
    title: string;
    rawInput: string;
    compiledPrompt: string;
    mode: "image" | "video";
    modelId: string;
  }) => {
    if (!isAuthenticated) {
      openAuthDialog({ reason: "save_prompt" });
      return;
    }
    sharePromptMutation.mutate(params);
  };

  const handleCopy = async (key: string, text: string, label = "Copied to clipboard") => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
      toast({ title: label });
    }
  };

  const imageAxes = imageResult
    ? [
        { label: "Subject", value: imageResult.breakdown.subject },
        { label: "Style & Medium", value: imageResult.breakdown.styleAndMedium },
        { label: "Lighting & Color", value: imageResult.breakdown.lightingAndColor },
        { label: "Camera & Composition", value: imageResult.breakdown.cameraAndComposition },
        { label: "Mood & Atmosphere", value: imageResult.breakdown.moodAndAtmosphere },
        { label: "Negative Guardrails", value: imageResult.breakdown.negativePrompt },
      ]
    : [];

  const seoMeta = React.useMemo(
    () =>
      dedicatedVideoRoute ? STATIC_ROUTE_SEO.videoToPrompt() : STATIC_ROUTE_SEO.home(HOME_AEO_FAQS),
    [dedicatedVideoRoute],
  );

  return (
    <div className="space-y-3.5">
      <SeoHead meta={seoMeta} />
      {!isAuthenticated && !dedicatedVideoRoute ? (
        <div className="text-center max-w-4xl mx-auto pt-0 pb-1 space-y-1">
          <div className="hidden sm:inline-flex [@media(max-height:760px)]:hidden flex-wrap items-center justify-center gap-2 px-3 py-0.5 rounded-full bg-[var(--accent-subtle-bg)] border border-[var(--separator-strong)] font-mono text-[11px] uppercase tracking-[0.08em] font-normal text-[var(--text-primary)] max-w-full">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
            <span>The Operating System for Prompts</span>
          </div>

          <h1 className="text-[19px] sm:text-2xl lg:text-[34px] font-medium tracking-[-0.03em] leading-[1.08] text-balance text-[var(--text-primary)]">
            Prompts are trade secrets{" "}
            <span className="text-gradient-brand whitespace-nowrap">creators rarely share</span>
          </h1>

          <p className="text-xs sm:text-sm [@media(max-height:640px)]:hidden text-[var(--text-secondary)] max-w-2xl mx-auto leading-snug">
            Drop any video clip, YouTube link, or reference image to extract camera motion,
            lighting, and a copy-ready prompt.
          </p>

          <div className="hidden sm:inline-flex [@media(max-height:720px)]:hidden items-center gap-1.5 text-xs text-[var(--success-text)] font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Privacy by default: We never train on your prompts or uploads.</span>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          {dedicatedVideoRoute ? (
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
              Video to Prompt Generator
            </h1>
          ) : isAuthenticated ? (
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
              Video/Image to Prompt
            </h1>
          ) : (
            <h2 className="text-lg font-semibold tracking-tight">Video/Image to Prompt</h2>
          )}
          {isAuthenticated || dedicatedVideoRoute ? (
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {activeMediaKind === "image"
                ? "Image detected — extracts lighting, lens optics, style, and a copy-ready prompt."
                : "Drop a video clip, reference image, or paste a YouTube URL — auto-detected."}
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left Pane: Unified Smart Dropzone + Inline YouTube URL + Contextual Controls */}
        <section
          aria-label="Reference media input"
          data-animate={animateCard("reverseEngineerInput")}
          className="rounded-xl p-4 flat-surface space-y-3"
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (dragLeaveTimerRef.current !== null) {
                window.clearTimeout(dragLeaveTimerRef.current);
                dragLeaveTimerRef.current = null;
              }
              setIsDragging(true);
            }}
            onDragLeave={() => {
              if (dragLeaveTimerRef.current !== null) {
                window.clearTimeout(dragLeaveTimerRef.current);
              }
              dragLeaveTimerRef.current = window.setTimeout(() => {
                setIsDragging(false);
                dragLeaveTimerRef.current = null;
              }, DRAG_LEAVE_COYOTE_MS);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragLeaveTimerRef.current !== null) {
                window.clearTimeout(dragLeaveTimerRef.current);
                dragLeaveTimerRef.current = null;
              }
              setIsDragging(false);
              handleMediaFile(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
              isDragging
                ? "border-[var(--accent-primary)] bg-[var(--accent-subtle-bg)]"
                : "border-[var(--separator-strong)] bg-[var(--surface-2)]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Upload reference media"
              accept="video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleMediaFile(e.target.files?.[0])}
            />

            {selectedVideo ? (
              <div className="space-y-3">
                {selectedVideo.previewUrl ? (
                  <video
                    src={selectedVideo.previewUrl}
                    controls
                    muted
                    playsInline
                    onLoadedMetadata={(e) => {
                      const dur = Math.round(e.currentTarget.duration * 10) / 10;
                      if (Number.isFinite(dur) && dur > 0) {
                        setSelectedVideo((prev) => (prev ? { ...prev, durationSec: dur } : prev));
                        const nextStart = parsedStart >= dur ? 0 : parsedStart;
                        if (nextStart !== parsedStart) {
                          setStartOffsetSec(String(nextStart));
                        }
                        setEndOffsetSec(
                          String(Math.min(Math.ceil(dur), nextStart + limits.maxDurationSec)),
                        );
                      }
                    }}
                    className="max-h-56 w-full mx-auto rounded-lg bg-black border border-[var(--separator-subtle)]"
                  />
                ) : null}
                <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
                  <span className="truncate max-w-[200px] font-medium text-[var(--text-primary)]">
                    {selectedVideo.file.name}
                  </span>
                  <span>
                    {(selectedVideo.file.size / (1024 * 1024)).toFixed(1)} MB
                    {selectedVideo.durationSec ? ` · ${selectedVideo.durationSec}s` : ""}
                  </span>
                  <Button variant="ghost" size="sm" onClick={handleClearMedia}>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </Button>
                </div>
              </div>
            ) : selectedImage ? (
              <div className="space-y-3">
                <img
                  src={selectedImage.previewUrl}
                  alt={selectedImage.name}
                  className="max-h-60 mx-auto rounded-lg object-contain border border-[var(--separator-subtle)]"
                />
                <div className="flex items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
                  <span className="truncate max-w-[220px] font-medium text-[var(--text-primary)]">
                    {selectedImage.name}
                  </span>
                  <Button variant="ghost" size="sm" onClick={handleClearMedia}>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2 py-1">
                <Upload className="w-6 h-6 mx-auto text-[var(--accent-text)] opacity-80" />
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Drop a video clip or reference image here
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    MP4, WebM, MOV (up to {limits.maxDurationSec}s · {maxMb} MB) or PNG, JPEG, WebP
                    (up to 4 MB)
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    fileInputRef.current?.click();
                  }}
                >
                  Choose Video or Image
                </Button>
              </div>
            )}
          </div>

          {/* Inline YouTube URL Bar (no separate tab needed) */}
          {!selectedImage ? (
            <div className="space-y-1 rounded-xl p-2.5 bg-[var(--surface-2)] border border-[var(--separator-subtle)]">
              <label
                htmlFor="video-re-youtube-url"
                className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>YouTube URL</span>
              </label>
              <input
                id="video-re-youtube-url"
                type="url"
                value={youtubeUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setYoutubeUrl(val);
                  setValidationError(null);
                  if (val.trim() && selectedVideo) {
                    setSelectedVideo(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }
                }}
                placeholder="Paste any YouTube URL"
                className="w-full rounded-lg px-2.5 py-1.5 text-xs sm:text-sm bg-[var(--surface-1)] text-[var(--text-primary)] border border-[var(--separator-subtle)] focus-ring"
              />
            </div>
          ) : null}

          {/* Progressive Disclosure: Video Trim & Generator OR Image Output Modality */}
          {activeMediaKind === "image" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 bg-[var(--surface-2)] border border-[var(--separator-subtle)]">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Output Prompt Type
              </span>
              <Tabs
                ariaLabel="Target modality"
                value={imageTargetMode}
                onValueChange={setImageTargetMode}
                options={[
                  { value: "image", label: "Image Prompt" },
                  { value: "video", label: "Video Motion Prompt" },
                ]}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="video-re-start"
                  className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Start (sec)
                </label>
                <input
                  id="video-re-start"
                  type="number"
                  min={0}
                  max={maxAllowedStart}
                  step={1}
                  value={startOffsetSec}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      setStartOffsetSec("");
                      return;
                    }
                    const num = Number.parseFloat(raw);
                    if (!Number.isFinite(num)) return;
                    const newStart = Math.max(0, Math.min(num, maxAllowedStart));
                    setStartOffsetSec(String(newStart));

                    const curEnd = Number.parseFloat(endOffsetSec);
                    if (Number.isFinite(curEnd)) {
                      const maxUploadEnd =
                        knownUploadDuration !== undefined
                          ? Math.ceil(knownUploadDuration)
                          : newStart + limits.maxDurationSec;
                      if (curEnd > newStart + limits.maxDurationSec || curEnd <= newStart) {
                        setEndOffsetSec(
                          String(Math.min(newStart + limits.maxDurationSec, maxUploadEnd)),
                        );
                      }
                    }
                  }}
                  className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-[var(--surface-2)] text-[var(--text-primary)] border border-[var(--separator-subtle)] focus-ring"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="video-re-end"
                  className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  End (sec)
                </label>
                <input
                  id="video-re-end"
                  type="number"
                  min={parsedStart + 1}
                  max={maxAllowedEnd}
                  step={1}
                  placeholder={`max ${maxAllowedEnd}s`}
                  value={endOffsetSec}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      setEndOffsetSec("");
                      return;
                    }
                    const num = Number.parseFloat(raw);
                    if (!Number.isFinite(num)) return;
                    if (num < 0) {
                      setEndOffsetSec("0");
                      return;
                    }
                    const clamped = Math.min(num, maxAllowedEnd);
                    setEndOffsetSec(String(clamped));
                  }}
                  className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-[var(--surface-2)] text-[var(--text-primary)] border border-[var(--separator-subtle)] focus-ring"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="video-re-generator"
                  className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  AI Tool
                </label>
                <select
                  id="video-re-generator"
                  value={targetGenerator}
                  onChange={(e) => setTargetGenerator(e.target.value as VideoGeneratorTarget)}
                  className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-[var(--surface-2)] text-[var(--text-primary)] border border-[var(--separator-subtle)] focus-ring"
                >
                  {GENERATOR_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="reverse-engineer-notes"
              className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
            >
              What do you want to change? (Optional)
            </label>
            <input
              id="reverse-engineer-notes"
              type="text"
              value={focusNotes}
              onChange={(e) => setFocusNotes(e.target.value)}
              placeholder={
                activeMediaKind === "image"
                  ? "e.g. Make the cat pink, change lighting to sunset"
                  : "e.g. Make the cat pink, change background to Tokyo at night"
              }
              className="w-full rounded-lg px-2.5 py-2 text-xs sm:text-sm bg-[var(--surface-2)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--separator-subtle)] focus-ring"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--separator-subtle)]">
            <span className="text-xs text-[var(--text-secondary)]">
              {videoResult?.remainingDailyRuns !== null &&
              videoResult?.remainingDailyRuns !== undefined
                ? `${videoResult.remainingDailyRuns} run(s) left today`
                : activeMediaKind === "image"
                  ? "Extracts style, lighting, camera & copy-ready prompt"
                  : "Extracts scene guide, shots & audio cues"}
            </span>

            <div className="flex items-center gap-2">
              {videoMutation.isPending ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    abortRef.current?.abort();
                    setStageMessage(null);
                  }}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </Button>
              ) : null}
              <Button variant="primary-inverse" onClick={handleRun} disabled={isAnalyzing}>
                {activeMediaKind === "image" ? (
                  <ImagePlus className="w-4 h-4" />
                ) : (
                  <Clapperboard className="w-4 h-4" />
                )}
                <span>
                  {isAnalyzing
                    ? activeMediaKind === "image"
                      ? "Analyzing Image..."
                      : "Analyzing Video..."
                    : activeMediaKind === "image"
                      ? "Get Prompt from Image"
                      : "Get Prompt from Video"}
                </span>
              </Button>
            </div>
          </div>

          {validationError ? (
            <div
              role="alert"
              className="rounded-lg p-3 text-xs bg-[var(--danger-bg)] text-[var(--danger-text)] border border-[var(--danger-text)]/30"
            >
              {validationError}
            </div>
          ) : null}
        </section>

        {/* Right Pane: Live Progress / Video Storyboard / Image 6-Axis Breakdown */}
        <section
          aria-label="Reverse engineered storyboard and prompt"
          data-animate={animateCard("reverseEngineerOutput")}
          className={`rounded-xl p-5 flat-surface space-y-5 transition-all duration-300 ${
            impactPulse ? "ring-2 ring-[var(--accent-primary)]/60" : ""
          }`}
        >
          {isAnalyzing ? (
            <div aria-busy="true" className="py-8 space-y-4">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-primary)] animate-ping" />
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    {stageMessage ??
                      (activeMediaKind === "image"
                        ? "Inspecting lighting, lens optics & visual DNA..."
                        : "Analyzing video frames, motion & audio (usually 15–45s)...")}
                  </span>
                </div>
                {elapsedSec > 0 ? (
                  <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                    {elapsedSec}s
                  </span>
                ) : null}
              </div>
              <div className="space-y-3 animate-pulse">
                <div className="h-20 w-full rounded-lg bg-[var(--surface-2)]" />
                <div className="h-24 w-full rounded-lg bg-[var(--surface-2)]" />
                <div className="h-32 w-full rounded-xl bg-[var(--surface-2)]" />
              </div>
            </div>
          ) : videoResult ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="framework">
                    {videoResult.shots.length} Shot{videoResult.shots.length === 1 ? "" : "s"} ·{" "}
                    {videoResult.overview.aspectRatio}
                  </Badge>
                  <span className="text-xs text-[var(--text-secondary)]">
                    {videoResult.overview.pacingStyle}
                  </span>
                </div>
                <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                  {videoResult.latencyMs}ms
                </span>
              </div>

              {/* Swap Subject, Keep Cinematography Remix Bar */}
              <div className="rounded-xl p-3.5 bg-[var(--surface-2)] border border-[var(--separator-strong)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="video-re-remix-subject"
                    className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Swap Subject, Keep Cinematography</span>
                  </label>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    Locks camera, lens &amp; lighting
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="video-re-remix-subject"
                    type="text"
                    value={remixSubject}
                    onChange={(e) => setRemixSubject(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isAnalyzing) {
                        e.preventDefault();
                        handleRemix();
                      }
                    }}
                    placeholder="e.g. a matte black espresso machine on honed stone..."
                    className="flex-1 rounded-lg px-3 py-1.5 text-xs bg-[var(--surface-1)] text-[var(--text-primary)] border border-[var(--separator-subtle)] focus-ring"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isAnalyzing}
                    onClick={() => handleRemix()}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Remix Shot</span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {REMIX_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => handleRemix(preset.instruction)}
                      className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--separator-subtle)] hover:border-[var(--separator-strong)] transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scene & Style Guide Summary */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Scene &amp; Style Guide
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    {
                      label: "Subject & Wardrobe",
                      value: videoResult.continuityBible.subjectAndWardrobe,
                    },
                    {
                      label: "Environment & Set",
                      value: videoResult.continuityBible.environmentAndSet,
                    },
                    {
                      label: "Lighting & Color",
                      value: videoResult.continuityBible.lightingAndColorGrade,
                    },
                    {
                      label: "Lens & Optics",
                      value: videoResult.continuityBible.lensAndOpticalDna,
                    },
                    {
                      label: "Audio & Music DNA",
                      value: videoResult.continuityBible.audioAndMusicDna,
                    },
                    {
                      label: "Negative Guardrails",
                      value: videoResult.continuityBible.negativeGuardrails,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--separator-subtle)] space-y-1"
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        {item.label}
                      </div>
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {item.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Shot-by-Shot Storyboard */}
              {videoResult.shots.length > 0 ? (
                <div className="space-y-2.5 pt-2 border-t border-[var(--separator-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Shot-by-Shot Storyboard
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      Estimated timestamps
                    </span>
                  </div>

                  <div className="space-y-2">
                    {videoResult.shots.map((shot, idx) => {
                      const isExpanded = Boolean(expandedShots[shot.shotNumber]);
                      const thumb = shotThumbnails[idx];
                      return (
                        <article
                          key={shot.shotNumber}
                          className="rounded-lg bg-[var(--surface-2)] border border-[var(--separator-subtle)] overflow-hidden"
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedShots((prev) => ({
                                ...prev,
                                [shot.shotNumber]: !isExpanded,
                              }))
                            }
                            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-3)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={`Shot ${shot.shotNumber} keyframe`}
                                  className="w-16 h-10 rounded object-cover shrink-0 border border-[var(--separator-subtle)]"
                                />
                              ) : null}
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[var(--text-primary)]">
                                  Shot {shot.shotNumber} · ~{shot.startTime}–{shot.endTime} (est.)
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                                  {shot.transitionIn} · {shot.motionAndCamera}
                                </div>
                              </div>
                            </div>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
                            ) : (
                              <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
                            )}
                          </button>

                          {isExpanded ? (
                            <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--separator-subtle)] space-y-2.5 text-xs">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={`Shot ${shot.shotNumber} preview frame`}
                                  className="w-full max-h-44 rounded-lg object-cover border border-[var(--separator-subtle)] bg-black"
                                />
                              ) : null}
                              <div>
                                <div className="font-semibold text-[var(--text-secondary)] mb-0.5">
                                  Motion &amp; Camera
                                </div>
                                <p className="text-[var(--text-primary)]">{shot.motionAndCamera}</p>
                              </div>
                              {shot.audioCue ? (
                                <div>
                                  <div className="font-semibold text-[var(--text-secondary)] mb-0.5">
                                    Audio / Dialogue Cue
                                  </div>
                                  <p className="text-[var(--text-primary)]">{shot.audioCue}</p>
                                </div>
                              ) : null}
                              <div className="p-2.5 rounded bg-[var(--surface-1)] border border-[var(--separator-subtle)] space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--text-secondary)]">
                                    First-Frame Image Prompt (I2V Anchor)
                                  </span>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                      handleCopy(
                                        `ff-${shot.shotNumber}`,
                                        shot.firstFramePrompt,
                                        "Copied first-frame prompt",
                                      )
                                    }
                                  >
                                    {copiedKey === `ff-${shot.shotNumber}` ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>Copy</span>
                                  </Button>
                                </div>
                                <p className="text-[var(--text-primary)]">
                                  {shot.firstFramePrompt}
                                </p>
                              </div>
                              <div className="p-2.5 rounded bg-[var(--surface-1)] border border-[var(--separator-subtle)] space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--text-secondary)]">
                                    Shot Video Prompt
                                  </span>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                      handleCopy(
                                        `sp-${shot.shotNumber}`,
                                        shot.shotPrompt,
                                        "Copied shot video prompt",
                                      )
                                    }
                                  >
                                    {copiedKey === `sp-${shot.shotNumber}` ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>Copy</span>
                                  </Button>
                                </div>
                                <p className="text-[var(--text-primary)] whitespace-pre-wrap">
                                  {shot.shotPrompt}
                                </p>
                              </div>
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Master Prompt with Model-Native Export Tabs */}
              <div className="space-y-2.5 pt-3 border-t border-[var(--separator-subtle)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Master Video Prompt
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    Instant model-native export · Ready to paste
                  </span>
                </div>
                <Tabs
                  ariaLabel="Export prompt format"
                  value={exportDialect}
                  onValueChange={setExportDialect}
                  options={VIDEO_EXPORT_DIALECT_OPTIONS}
                />
                <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--separator-subtle)] overflow-x-auto">
                  <SanitizedPromptRenderer content={activeExportPrompt} />
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <Button
                    variant="solid"
                    size="sm"
                    onClick={() =>
                      handleCopy(
                        `master-${exportDialect}`,
                        activeExportPrompt,
                        exportDialect === "original"
                          ? "Copied master video prompt"
                          : `Copied ${exportDialect.replace("_", " / ").toUpperCase()} prompt`,
                      )
                    }
                  >
                    {copiedKey === `master-${exportDialect}` ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>Copy Master Prompt</span>
                  </Button>

                  <AuthGate
                    reason="save_prompt"
                    onSafeReplay={() => saveMutation.mutate()}
                    onAuthenticatedAction={() => saveMutation.mutate()}
                  >
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={saveMutation.isPending || isSaved}
                      aria-pressed={isSaved}
                    >
                      <Bookmark
                        className={`w-3.5 h-3.5 text-[var(--accent-text)] ${isSaved ? "fill-current" : ""}`}
                        fill={isSaved ? "currentColor" : "none"}
                      />
                      <span>
                        {saveMutation.isPending
                          ? "Saving..."
                          : isSaved
                            ? "Saved"
                            : "Save to Library"}
                      </span>
                    </Button>
                  </AuthGate>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={sharePromptMutation.isPending}
                    onClick={() =>
                      handleShareResult({
                        title: `Video Prompt (${videoResult.overview.aspectRatio})`,
                        rawInput:
                          youtubeUrl.trim() || selectedVideo?.file.name || "Reference video",
                        compiledPrompt: activeExportPrompt,
                        mode: "video",
                        modelId: videoResult.modelId || "google-video",
                      })
                    }
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{sharePromptMutation.isPending ? "Sharing..." : "Share Link"}</span>
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      composerActions.applyTemplateDraft(videoResult.suggestedDraft);
                      toast({
                        title: "Loaded into Composer",
                        description: "Switched Composer to video mode.",
                      });
                      navigate("/compile");
                    }}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Edit in Prompt Generator</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            </>
          ) : imageResult ? (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="framework">Style, Lighting &amp; Camera</Badge>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Target: {imageTargetMode.toUpperCase()}
                  </span>
                </div>
                <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                  {imageResult.latencyMs}ms
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {imageAxes.map((axis) => (
                  <div
                    key={axis.label}
                    className="p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--separator-subtle)] space-y-1"
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      {axis.label}
                    </div>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                      {axis.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-3 border-t border-[var(--separator-subtle)]">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Reconstructed Prompt
                </div>
                <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--separator-subtle)] overflow-x-auto">
                  <SanitizedPromptRenderer content={imageResult.reconstructedPrompt} />
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <Button
                    variant="solid"
                    size="sm"
                    onClick={() =>
                      handleCopy(
                        "image-master",
                        imageResult.reconstructedPrompt,
                        "Copied reconstructed prompt",
                      )
                    }
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Prompt</span>
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={sharePromptMutation.isPending}
                    onClick={() =>
                      handleShareResult({
                        title: "Image to Prompt",
                        rawInput: focusNotes.trim() || selectedImage?.name || "Reference image",
                        compiledPrompt: imageResult.reconstructedPrompt,
                        mode: imageTargetMode,
                        modelId: imageResult.modelId || "imagen-3",
                      })
                    }
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{sharePromptMutation.isPending ? "Sharing..." : "Share Link"}</span>
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      composerActions.applyTemplateDraft(imageResult.suggestedDraft);
                      toast({
                        title: "Loaded into Composer",
                        description: `Switched Composer to ${imageResult.suggestedDraft.mode} mode.`,
                      });
                      navigate("/compile");
                    }}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Edit in Prompt Generator</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center space-y-2 text-[var(--text-secondary)]">
              <Film className="w-8 h-8 mx-auto opacity-60" />
              <div className="text-sm font-medium text-[var(--text-primary)]">
                Ready for Breakdown
              </div>
              <p className="text-xs max-w-sm mx-auto">
                Drop a video clip, paste a public YouTube link, or upload a reference image to
                extract camera choreography, lighting, and a ready-to-paste prompt.
              </p>
            </div>
          )}
        </section>
      </div>

      {dedicatedVideoRoute ? (
        <section
          aria-label="Video to prompt guide"
          className="rounded-xl p-6 flat-surface space-y-5 text-sm text-[var(--text-secondary)]"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Supported Inputs &amp; 30-Second Clip Window
              </h2>
              <p>
                Upload MP4, WebM, or MOV video files or paste any public YouTube URL. Trim any start
                and end window up to 30 seconds to focus on the exact camera movement and lighting
                you want to recreate.
              </p>
            </div>
            <div className="space-y-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Built for Video-to-Prompt, Not Text-to-Video
              </h2>
              <p>
                Unlike text-to-video generators or single-frame image extractors, Video Reverse
                Engineer inspects temporal motion, lens optics, scene transitions, and audio DNA
                across frames so you can paste directly into Veo, Sora, or Runway.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[var(--separator-subtle)] text-xs">
            <Link
              to="/docs/reverse-engineering-prompts"
              className="text-[var(--accent-text)] hover:underline font-medium"
            >
              Read the Reverse Engineering Guide
            </Link>
            <Link to="/compile" className="text-[var(--accent-text)] hover:underline font-medium">
              Open Prompt Generator
            </Link>
            <Link
              to="/templates?mode=video"
              className="text-[var(--accent-text)] hover:underline font-medium"
            >
              Browse Video Prompt Templates
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

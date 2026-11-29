import type { ReverseEngineerImageMime, ReverseEngineerOutput } from "@open-prompt-os/contracts";
import { Badge, Button, Tabs, Textarea, toast } from "@open-prompt-os/ui-web";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Copy, ImagePlus, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import * as React from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { SanitizedPromptRenderer } from "../components/output/output-card.js";
import { VideoReverseEngineerPanel } from "../components/reverse-engineer/video-reverse-engineer-panel.js";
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
import { openAuthDialog } from "../state/auth-dialog-store.js";
import { composerActions } from "../state/composer-store.js";

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIMES = new Set<ReverseEngineerImageMime>(["image/png", "image/jpeg", "image/webp"]);
const SAFE_DATA_URL_REGEX = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_THUMBNAIL_DATA_URL_LENGTH = 150_000;

function isAllowedMime(type: string): type is ReverseEngineerImageMime {
  return ALLOWED_MIMES.has(type as ReverseEngineerImageMime);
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
  initialModality = "image",
  syncUrlWithModality = false,
}: {
  readonly initialModality?: "image" | "video";
  readonly syncUrlWithModality?: boolean;
} = {}) {
  const isDedicatedVideoRoute = initialModality === "video";
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const animateCard = useCardHoverAnimation();
  const { isAuthenticated } = useAuthSession();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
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

  const [sourceModality, setSourceModality] = React.useState<"image" | "video">(initialModality);

  React.useEffect(() => {
    setSourceModality(initialModality);
  }, [initialModality]);

  const handleModalityChange = (next: "image" | "video") => {
    setSourceModality(next);
    if (!syncUrlWithModality) {
      return;
    }
    const targetPath = next === "video" ? "/video-to-prompt" : "/";
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
  };
  const [targetMode, setTargetMode] = React.useState<"image" | "video">("image");
  const [focusNotes, setFocusNotes] = React.useState("");
  const [selectedFile, setSelectedFile] = React.useState<{
    name: string;
    mimeType: ReverseEngineerImageMime;
    base64: string;
    previewUrl: string;
    thumbnailDataUrl?: string;
  } | null>(null);
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ReverseEngineerOutput | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) {
        throw new Error("Upload an image before running analysis.");
      }
      return orpcClient.prompts.reverseEngineer({
        imageBase64: selectedFile.base64,
        mimeType: selectedFile.mimeType,
        targetMode,
        focusNotes: focusNotes.trim() || undefined,
        previewImageDataUrl: selectedFile.thumbnailDataUrl,
      });
    },
    onSuccess: (data) => {
      setResult(data);
      qc.invalidateQueries({ queryKey: queryKeys.billing.status() });
    },
    onError: (err) => {
      if (err instanceof OrpcClientError && err.code === "QUOTA_EXCEEDED") {
        if (!isAuthenticated) {
          setValidationError(null);
          openAuthDialog({ reason: "quota_limit" });
          return;
        }
      }
      setValidationError(err instanceof Error ? err.message : "Reverse engineering failed.");
    },
  });

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    setValidationError(null);
    if (!isAllowedMime(file.type)) {
      setValidationError("Unsupported file type. Upload a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setValidationError("Image exceeds the 4 MB maximum file size.");
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = dataUrl.indexOf(",");
      if (commaIndex === -1) {
        setValidationError("Could not read image data.");
        return;
      }
      const base64 = dataUrl.slice(commaIndex + 1);
      const thumbnailDataUrl = await createThumbnailDataUrl(dataUrl);
      setSelectedFile({
        name: file.name,
        mimeType: file.type as ReverseEngineerImageMime,
        base64,
        previewUrl: dataUrl,
        thumbnailDataUrl,
      });
    };
    reader.onerror = () => {
      setValidationError("Failed to read the selected image file.");
    };
    reader.readAsDataURL(file);
  };

  const handleRun = () => {
    if (!requireAuth()) return;
    if (!selectedFile) {
      setValidationError("Upload a reference image (PNG, JPEG, or WebP) first.");
      return;
    }
    setValidationError(null);
    mutation.mutate();
  };

  const breakdownCards = result
    ? [
        { label: "Subject", value: result.breakdown.subject },
        { label: "Style & Medium", value: result.breakdown.styleAndMedium },
        { label: "Lighting & Color", value: result.breakdown.lightingAndColor },
        { label: "Camera & Composition", value: result.breakdown.cameraAndComposition },
        { label: "Mood & Atmosphere", value: result.breakdown.moodAndAtmosphere },
        { label: "Negative Guardrails", value: result.breakdown.negativePrompt },
      ]
    : [];

  const seoMeta = React.useMemo(
    () =>
      isDedicatedVideoRoute
        ? STATIC_ROUTE_SEO.videoToPrompt()
        : STATIC_ROUTE_SEO.home(HOME_AEO_FAQS),
    [isDedicatedVideoRoute],
  );

  return (
    <div className="space-y-6">
      <SeoHead meta={seoMeta} />
      {/* Dedicated Hero Section for Anonymous Visitors */}
      {!isAuthenticated && !isDedicatedVideoRoute ? (
        <div className="text-center max-w-4xl mx-auto pt-0 pb-2.5 sm:pt-0.5 sm:pb-5 [@media(max-height:640px)]:pb-2 [@media(max-height:600px)]:pb-1 space-y-1.5 sm:space-y-2.5">
          <div className="hidden sm:inline-flex [@media(max-height:640px)]:hidden flex-wrap items-center justify-center gap-2 px-3.5 py-1 rounded-full bg-[var(--accent-subtle-bg)] border border-[var(--separator-strong)] font-mono text-xs uppercase tracking-[0.08em] font-normal text-[var(--text-primary)] max-w-full">
            <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--accent-text)] shrink-0" />
            <span>The Operating System for Prompts</span>
          </div>

          <h1 className="text-[19px] sm:text-3xl lg:text-[40px] font-medium tracking-[-0.03em] leading-[1.08] text-balance text-[var(--text-primary)]">
            Prompts are trade secrets{" "}
            <span className="text-gradient-brand whitespace-nowrap">creators rarely share</span>
          </h1>

          <p className="text-xs sm:text-base [@media(max-height:600px)]:hidden text-[var(--text-secondary)] max-w-3xl mx-auto leading-relaxed">
            Top creators guard the exact wording that gets studio-grade AI results. Drop a rough
            idea below and hit Compile to generate the same pro-level structure in one click.
          </p>

          <div className="hidden sm:inline-flex [@media(max-height:640px)]:hidden items-center gap-2 text-xs sm:text-sm text-[var(--success-text)] font-medium">
            <ShieldCheck className="w-4 h-4" />
            <span>Privacy by default: We never train on your prompts.</span>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          {isDedicatedVideoRoute ? (
            <h1 className="text-2xl font-semibold tracking-tight">Video to Prompt Generator</h1>
          ) : isAuthenticated ? (
            <h1 className="text-2xl font-semibold tracking-tight">Reverse Engineer</h1>
          ) : (
            <h2 className="text-2xl font-semibold tracking-tight">Reverse Engineer</h2>
          )}
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {sourceModality === "video"
              ? "Upload an MP4, WebM, or MOV clip or paste a public YouTube link (up to 30s) to extract camera motion, lighting, and a copy-ready prompt for Veo, Sora, or Runway."
              : "Upload any reference image to extract lighting, lens, style, and a reusable prompt."}
          </p>
        </div>

        <Tabs
          ariaLabel="Source media type"
          value={sourceModality}
          onValueChange={handleModalityChange}
          options={[
            { value: "image", label: "Image" },
            { value: "video", label: "Video" },
          ]}
        />
      </div>

      {sourceModality === "video" ? (
        <VideoReverseEngineerPanel />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <section
            aria-label="Reference image upload"
            data-animate={animateCard("reverseEngineerInput")}
            className="rounded-xl p-5 flat-surface space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tabs
                ariaLabel="Target modality"
                value={targetMode}
                onValueChange={setTargetMode}
                options={[
                  { value: "image", label: "Image Prompt" },
                  { value: "video", label: "Video Motion Prompt" },
                ]}
              />
              <span className="text-xs text-[var(--text-secondary)]">Max 4 MB</span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFile(e.dataTransfer.files?.[0]);
              }}
              className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                isDragging
                  ? "border-[var(--accent-primary)] bg-[var(--accent-subtle-bg)]"
                  : "border-[var(--separator-strong)] bg-[var(--surface-2)]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Upload reference image"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />

              {selectedFile ? (
                <div className="space-y-3">
                  <img
                    src={selectedFile.previewUrl}
                    alt={selectedFile.name}
                    className="max-h-64 mx-auto rounded-lg object-contain border border-[var(--separator-subtle)]"
                  />
                  <div className="flex items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
                    <span className="truncate max-w-[220px] font-medium text-[var(--text-primary)]">
                      {selectedFile.name}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 py-4">
                  <ImagePlus className="w-8 h-8 mx-auto text-[var(--accent-text)] opacity-80" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      Drop a PNG, JPEG, or WebP image here
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">Maximum file size: 4 MB</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      fileInputRef.current?.click();
                    }}
                  >
                    Choose Image
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reverse-engineer-focus"
                className="text-xs font-semibold uppercase tracking-wider"
              >
                Focus Notes (Optional)
              </label>
              <Textarea
                id="reverse-engineer-focus"
                value={focusNotes}
                onChange={(e) => setFocusNotes(e.target.value)}
                placeholder="e.g. Emphasize lens focal length, film stock, or color grading..."
                className="min-h-[84px] bg-[var(--surface-2)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--separator-subtle)]">
              <span className="text-xs text-[var(--text-secondary)]">
                {result?.remainingDailyRuns !== null && result?.remainingDailyRuns !== undefined
                  ? `${result.remainingDailyRuns} reverse-engineer run(s) left today`
                  : "Extracts detailed copy-ready prompt"}
              </span>
              <Button variant="primary-inverse" onClick={handleRun} disabled={mutation.isPending}>
                <Sparkles className="w-4 h-4" />
                <span>{mutation.isPending ? "Analyzing Image..." : "Reverse Engineer Image"}</span>
              </Button>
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

          <section
            aria-label="Visual breakdown and reconstructed prompt"
            data-animate={animateCard("reverseEngineerOutput")}
            className="rounded-xl p-5 flat-surface space-y-5"
          >
            {!result ? (
              <div className="py-12 text-center space-y-2 text-[var(--text-secondary)]">
                <Sparkles className="w-8 h-8 mx-auto opacity-60" />
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Ready to Reconstruct Prompt
                </div>
                <p className="text-xs max-w-sm mx-auto">
                  Upload a reference image on the left to inspect its visual anatomy and generate a
                  customizable prompt draft.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="framework">6-Axis Visual Breakdown</Badge>
                  <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                    {result.latencyMs}ms
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {breakdownCards.map((card) => (
                    <div
                      key={card.label}
                      className="p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--separator-subtle)] space-y-1"
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        {card.label}
                      </div>
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {card.value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 pt-3 border-t border-[var(--separator-subtle)]">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Reconstructed Prompt
                  </div>
                  <div className="p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--separator-subtle)]">
                    <SanitizedPromptRenderer content={result.reconstructedPrompt} />
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <Button
                      variant="solid"
                      size="sm"
                      onClick={async () => {
                        const ok = await copyTextToClipboard(result.reconstructedPrompt);
                        if (ok) toast({ title: "Copied reconstructed prompt" });
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Prompt</span>
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        composerActions.applyTemplateDraft(result.suggestedDraft);
                        toast({
                          title: "Loaded into Composer",
                          description: `Switched Composer to ${result.suggestedDraft.mode} mode.`,
                        });
                        navigate("/compile");
                      }}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept into Composer</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {isDedicatedVideoRoute ? (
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
              Open Prompt Compiler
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

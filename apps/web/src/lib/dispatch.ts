import { toast } from "@open-prompt-os/ui-web";
import { trackEvent } from "./telemetry.js";

export type DispatchTarget = "chatgpt" | "claude" | "gemini" | "grok" | "clipboard";

export const MAX_DEEPLINK_URL_LENGTH = 1800;

export interface DispatchOutcome {
  readonly target: DispatchTarget;
  readonly method: "deeplink" | "clipboard_fallback" | "clipboard";
  readonly success: boolean;
  readonly url?: string;
}

const TARGET_LABELS: Record<DispatchTarget, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  grok: "Grok",
  clipboard: "Clipboard",
};

const TARGET_BASE_URLS: Record<Exclude<DispatchTarget, "clipboard">, string> = {
  chatgpt: "https://chatgpt.com/",
  claude: "https://claude.ai/new",
  gemini: "https://gemini.google.com/app",
  grok: "https://grok.com/",
};

export function buildDispatchUrl(
  target: Exclude<DispatchTarget, "clipboard">,
  promptText: string,
): string {
  const encoded = encodeURIComponent(promptText);
  switch (target) {
    case "chatgpt":
      return `https://chatgpt.com/?q=${encoded}`;
    case "claude":
      return `https://claude.ai/new?q=${encoded}`;
    case "gemini":
      return "https://gemini.google.com/app";
    case "grok":
      return `https://grok.com/?q=${encoded}`;
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function dispatchPrompt(
  target: DispatchTarget,
  promptText: string,
): Promise<DispatchOutcome> {
  const trimmed = promptText.trim();
  trackEvent("dispatch_attempted", { target, lengthChars: trimmed.length });

  if (!trimmed) {
    return { target, method: "clipboard", success: false };
  }

  if (target === "clipboard") {
    const copied = await copyTextToClipboard(trimmed);
    if (copied) {
      toast({
        title: "Copied to clipboard",
        description: "Prompt specification is ready to paste.",
      });
      trackEvent("dispatch_succeeded", { target, method: "clipboard" });
    } else {
      toast({
        title: "Clipboard permission denied",
        description: "Select the prompt text manually and press Cmd/Ctrl+C.",
        tone: "error",
      });
    }
    return { target, method: "clipboard", success: copied };
  }

  // Copy to clipboard before opening a new tab so focus remains available for clipboard write.
  const copied = await copyTextToClipboard(trimmed);
  const deepLinkUrl = buildDispatchUrl(target, trimmed);
  const baseOrigin = TARGET_BASE_URLS[target];
  const supportsDeepLink = target !== "gemini";

  // Open the base URL directly when deep-linking is unsupported (e.g. Gemini) or too long
  if (!supportsDeepLink || deepLinkUrl.length > MAX_DEEPLINK_URL_LENGTH) {
    if (typeof window !== "undefined") {
      window.open(baseOrigin, "_blank", "noopener,noreferrer");
    }
    const targetLabel = TARGET_LABELS[target];
    toast({
      title: copied ? `Copied & opened ${targetLabel}` : `Opened ${targetLabel}`,
      description: !supportsDeepLink
        ? copied
          ? `Prompt copied to your clipboard — paste it into ${targetLabel}.`
          : `Copy the prompt from the output card and paste it into ${targetLabel}.`
        : copied
          ? "Prompt exceeded safe URL length, so we copied it to your clipboard for pasting."
          : "Prompt exceeded safe URL length. Copy it from the output card.",
    });
    trackEvent("dispatch_succeeded", { target, method: "clipboard_fallback" });
    return {
      target,
      method: "clipboard_fallback",
      success: true,
      url: baseOrigin,
    };
  }

  if (typeof window !== "undefined") {
    window.open(deepLinkUrl, "_blank", "noopener,noreferrer");
  }

  toast({
    title: copied
      ? `Copied & opened ${TARGET_LABELS[target]}`
      : `Opened in ${TARGET_LABELS[target]}`,
    description: copied
      ? "Prompt copied to your clipboard and dispatched via deep link."
      : "Dispatched structured prompt via secure deep link.",
  });
  trackEvent("dispatch_succeeded", { target, method: "deeplink" });

  return {
    target,
    method: "deeplink",
    success: true,
    url: deepLinkUrl,
  };
}

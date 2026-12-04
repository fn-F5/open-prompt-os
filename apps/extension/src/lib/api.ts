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
import { API_BASE_URL_STORAGE_KEY, DEFAULT_API_BASE_URL } from "./messages.js";

export interface SessionUser {
  readonly id: string;
  readonly email: string;
  readonly name?: string | null;
  readonly plan?: string;
}

export class ExtensionApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = "API_ERROR") {
    super(message);
    this.name = "ExtensionApiError";
    this.status = status;
    this.code = code;
  }
}

const ALLOW_CUSTOM_API_URL =
  typeof import.meta !== "undefined" &&
  Boolean(import.meta.env?.DEV || import.meta.env?.VITE_EXT_DEV_TOOLS === "1");

export async function getApiBaseUrl(): Promise<string> {
  if (ALLOW_CUSTOM_API_URL && typeof chrome !== "undefined" && chrome.storage?.local) {
    const stored = await chrome.storage.local.get(API_BASE_URL_STORAGE_KEY);
    const val = stored[API_BASE_URL_STORAGE_KEY];
    if (typeof val === "string" && val.trim()) {
      return val.trim().replace(/\/+$/, "");
    }
  }
  return DEFAULT_API_BASE_URL;
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/+$/, "") || DEFAULT_API_BASE_URL;
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    await chrome.storage.local.set({ [API_BASE_URL_STORAGE_KEY]: cleaned });
  }
  return cleaned;
}

function extractRpcError(body: unknown, status: number): ExtensionApiError {
  if (status === 401) {
    return new ExtensionApiError(
      "Sign in to Open Prompt OS to extract and generate prompts.",
      401,
      "UNAUTHORIZED",
    );
  }
  if (status === 413) {
    return new ExtensionApiError(
      "Image is too large for upload. Please try a smaller image (under 3 MB).",
      413,
      "PAYLOAD_TOO_LARGE",
    );
  }
  if (body && typeof body === "object") {
    const outer = body as Record<string, unknown>;
    const record =
      outer.json && typeof outer.json === "object"
        ? (outer.json as Record<string, unknown>)
        : outer;
    const nestedError =
      record.error && typeof record.error === "object"
        ? (record.error as Record<string, unknown>)
        : undefined;
    const data =
      record.data && typeof record.data === "object"
        ? (record.data as Record<string, unknown>)
        : undefined;
    const message =
      (typeof record.message === "string" ? record.message : undefined) ??
      (typeof nestedError?.message === "string" ? nestedError.message : undefined) ??
      (typeof data?.message === "string" ? data.message : undefined) ??
      `Request failed (${status})`;
    const rawCode =
      (typeof data?.code === "string" ? data.code : undefined) ??
      (typeof nestedError?.code === "string" ? nestedError.code : undefined) ??
      (typeof record.code === "string" ? record.code : undefined);
    const isQuotaError =
      rawCode === "QUOTA_EXCEEDED" ||
      status === 403 ||
      /QUOTA_EXCEEDED|daily limit|quota/i.test(message);
    const code = isQuotaError
      ? "QUOTA_EXCEEDED"
      : (rawCode ?? (status === 429 ? "RATE_LIMITED" : "API_ERROR"));
    return new ExtensionApiError(message, status, code);
  }
  if (status === 403) {
    return new ExtensionApiError(
      "You've reached your daily free limit. Upgrade to Pro to continue.",
      403,
      "QUOTA_EXCEEDED",
    );
  }
  return new ExtensionApiError(`Request failed (${status})`, status);
}

async function postRpc<T>(path: string, input: unknown, signal?: AbortSignal): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ json: input }),
    signal,
  });

  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    throw extractRpcError(parsed, res.status);
  }

  if (parsed && typeof parsed === "object" && "json" in (parsed as Record<string, unknown>)) {
    return (parsed as { json: T }).json;
  }
  return parsed as T;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const baseUrl = await getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/auth/get-session`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: SessionUser | null };
    return data?.user ?? null;
  } catch {
    return null;
  }
}

export async function getBillingStatus(): Promise<BillingStatus | null> {
  try {
    return await postRpc<BillingStatus>("/rpc/billing/status", {});
  } catch {
    return null;
  }
}

export interface SseEvent {
  readonly event: string;
  readonly data: string;
}

/**
 * Pure SSE frame parser (supports multi-line data fields and CRLF/LF delimiters).
 */
export function parseSseChunk(buffer: string): { events: SseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: SseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join("\n") });
    }
  }

  return { events, rest };
}

export async function streamVideoToPrompt(
  params: {
    youtubeUrl: string;
    startOffsetSec: number;
    endOffsetSec: number;
    targetGenerator: VideoGeneratorTarget;
    focusNotes?: string;
  },
  callbacks: {
    onStage?: (message: string) => void;
    signal?: AbortSignal;
  } = {},
): Promise<VideoReverseEngineerOutput> {
  const baseUrl = await getApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/prompts/reverse-engineer-video/stream`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sourceType: "youtube",
      youtubeUrl: params.youtubeUrl,
      startOffsetSec: params.startOffsetSec,
      endOffsetSec: params.endOffsetSec,
      targetGenerator: params.targetGenerator,
      focusNotes: params.focusNotes?.trim() || undefined,
    }),
    signal: callbacks.signal,
  });

  if (!res.ok) {
    let body: unknown = null;
    try {
      body = (await res.json()) as unknown;
    } catch {
      body = null;
    }
    throw extractRpcError(body, res.status);
  }

  if (!res.body) {
    throw new ExtensionApiError("Empty stream response from server.", 502);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: VideoReverseEngineerOutput | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSseChunk(buffer);
    buffer = rest;

    for (const evt of events) {
      if (evt.event === "stage") {
        try {
          const parsed = JSON.parse(evt.data) as { message?: string };
          if (parsed.message) callbacks.onStage?.(parsed.message);
        } catch {
          callbacks.onStage?.(evt.data);
        }
      } else if (evt.event === "done") {
        finalResult = JSON.parse(evt.data) as VideoReverseEngineerOutput;
      } else if (evt.event === "error") {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(evt.data) as unknown;
        } catch {
          parsed = { message: evt.data };
        }
        throw extractRpcError(parsed, 500);
      }
    }
  }

  if (!finalResult) {
    throw new ExtensionApiError("Stream ended before returning a prompt.", 502);
  }
  return finalResult;
}

export function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(",");
  if (dataUrl.startsWith("data:") && commaIdx !== -1) {
    return dataUrl.slice(commaIdx + 1).trim();
  }
  return dataUrl.trim();
}

export async function runImageToPrompt(params: {
  imageDataUrl: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  targetMode: "image" | "video";
  focusNotes?: string;
}): Promise<ReverseEngineerOutput> {
  return postRpc<ReverseEngineerOutput>("/rpc/prompts/reverseEngineer", {
    imageBase64: stripDataUrlPrefix(params.imageDataUrl),
    mimeType: params.mimeType,
    targetMode: params.targetMode,
    focusNotes: params.focusNotes?.trim() || undefined,
  });
}

export async function streamGeneratePrompt(
  params: {
    rawInput: string;
    mode: ComposerMode;
    framework: PromptFramework;
    modelId: string;
  },
  callbacks: {
    onChunk?: (text: string) => void;
    signal?: AbortSignal;
  } = {},
): Promise<{ compiledPrompt: string }> {
  const baseUrl = await getApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/prompts/compose/stream`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      interactionId:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `ext_${Date.now()}`,
      draft: {
        rawInput: params.rawInput,
        mode: params.mode,
        framework: params.framework,
        modelId: params.modelId,
        constraints: [],
        guardrails: [],
        advanced: { length: "balanced" },
      },
    }),
    signal: callbacks.signal,
  });

  if (!res.ok) {
    let body: unknown = null;
    try {
      body = (await res.json()) as unknown;
    } catch {
      body = null;
    }
    throw extractRpcError(body, res.status);
  }

  if (!res.body) {
    throw new ExtensionApiError("Empty stream response from server.", 502);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  let finalPrompt: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSseChunk(buffer);
    buffer = rest;

    for (const evt of events) {
      if (evt.event === "text-delta" || evt.event === "delta" || evt.event === "chunk") {
        try {
          const parsed = JSON.parse(evt.data) as { text?: string; delta?: string };
          const piece = parsed.text ?? parsed.delta ?? "";
          if (piece) {
            accumulated += piece;
            callbacks.onChunk?.(accumulated);
          }
        } catch {
          accumulated += evt.data;
          callbacks.onChunk?.(accumulated);
        }
      } else if (evt.event === "done") {
        const parsed = JSON.parse(evt.data) as { compiledPrompt?: string };
        finalPrompt = parsed.compiledPrompt ?? accumulated;
      } else if (evt.event === "error") {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(evt.data) as unknown;
        } catch {
          parsed = { message: evt.data };
        }
        throw extractRpcError(parsed, 500);
      }
    }
  }

  if (!finalPrompt && !accumulated) {
    throw new ExtensionApiError("Stream ended before generating a prompt.", 502);
  }
  return { compiledPrompt: finalPrompt ?? accumulated };
}

export async function runFixPrompt(params: {
  originalPrompt: string;
  failedOutput?: string;
}): Promise<RefinePromptOutput> {
  return postRpc<RefinePromptOutput>("/rpc/prompts/refine", {
    originalPrompt: params.originalPrompt,
    mode: params.failedOutput?.trim() ? "autopsy" : "improve",
    failedOutput: params.failedOutput?.trim() || undefined,
    targetLength: "balanced",
  });
}

export async function listLibraryPrompts(search?: string): Promise<SavedPromptItem[]> {
  const res = await postRpc<{ items?: SavedPromptItem[] } | SavedPromptItem[]>(
    "/rpc/prompts/history",
    {
      search: search?.trim() || undefined,
    },
  );
  if (Array.isArray(res)) return res;
  return Array.isArray(res?.items) ? res.items : [];
}

export async function savePromptToLibrary(params: {
  title: string;
  rawInput: string;
  compiledPrompt: string;
  mode: ComposerMode;
  tags?: string[];
}): Promise<SavedPromptItem> {
  return postRpc<SavedPromptItem>("/rpc/prompts/save", {
    title: params.title.slice(0, 120),
    rawInput: params.rawInput.slice(0, 8000),
    compiledPrompt: params.compiledPrompt.slice(0, 16000),
    mode: params.mode,
    framework: "costar",
    modelId: params.mode === "video" ? "google-video" : "gpt-4.1",
    tags: params.tags ?? ["chrome-extension", params.mode],
  });
}

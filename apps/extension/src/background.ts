import {
  type ExtensionMessage,
  PENDING_HANDOFF_STORAGE_KEY,
  type PendingHandoff,
} from "./lib/messages.js";

const MENU_IMAGE_TO_PROMPT = "opos-image-to-prompt";
const MENU_FIX_SELECTION = "opos-fix-selection";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

async function saveHandoff(handoff: PendingHandoff): Promise<void> {
  await chrome.storage.session.set({ [PENDING_HANDOFF_STORAGE_KEY]: handoff });
  try {
    await chrome.runtime.sendMessage({
      type: "PENDING_HANDOFF_UPDATED",
      payload: handoff,
    } satisfies ExtensionMessage);
  } catch {
    // Side panel may still be opening; it will read from chrome.storage.session on mount.
  }
}

async function openSidePanelForTab(tab?: chrome.tabs.Tab): Promise<void> {
  if (tab?.windowId !== undefined) {
    await chrome.sidePanel.open({ windowId: tab.windowId });
    return;
  }
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.windowId !== undefined) {
    await chrome.sidePanel.open({ windowId: activeTab.windowId });
  }
}

async function fetchImageAsDataUrl(
  imageUrl: string,
): Promise<{ dataUrl: string; mimeType: "image/png" | "image/jpeg" | "image/webp" }> {
  const res = await fetch(imageUrl);
  if (!res.ok) {
    throw new Error(`Could not fetch image (${res.status})`);
  }
  const blob = await res.blob();
  const normalizedMime = blob.type === "image/jpg" ? "image/jpeg" : blob.type;
  if (!ALLOWED_IMAGE_MIME.has(normalizedMime)) {
    throw new Error("Only PNG, JPEG, and WebP images are supported.");
  }
  if (blob.size > MAX_IMAGE_BYTES) {
    throw new Error("Image exceeds the 4 MB limit.");
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  const mimeType = normalizedMime as "image/png" | "image/jpeg" | "image/webp";
  return {
    dataUrl: `data:${mimeType};base64,${base64}`,
    mimeType,
  };
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_IMAGE_TO_PROMPT,
      title: "Get Prompt from Image (Open Prompt OS)",
      contexts: ["image"],
    });
    chrome.contextMenus.create({
      id: MENU_FIX_SELECTION,
      title: "Fix Selected Prompt (Open Prompt OS)",
      contexts: ["selection"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const srcUrl = info.srcUrl;
  if (info.menuItemId === MENU_IMAGE_TO_PROMPT && srcUrl) {
    void (async () => {
      await openSidePanelForTab(tab);
      try {
        const { dataUrl, mimeType } = await fetchImageAsDataUrl(srcUrl);
        await saveHandoff({
          kind: "image",
          imageDataUrl: dataUrl,
          mimeType,
          sourceUrl: srcUrl,
          autoRun: true,
          createdAt: Date.now(),
        });
      } catch (err) {
        await saveHandoff({
          kind: "fix",
          promptText: `Could not load image directly (${err instanceof Error ? err.message : "blocked by site"}). Download and drop it into Video/Image to Prompt.`,
          createdAt: Date.now(),
        });
      }
    })();
    return;
  }

  const selectionText = info.selectionText;
  if (info.menuItemId === MENU_FIX_SELECTION && selectionText) {
    void (async () => {
      await openSidePanelForTab(tab);
      await saveHandoff({
        kind: "fix",
        promptText: selectionText.trim(),
        sourceHost: tab?.url ? new URL(tab.url).hostname : undefined,
        createdAt: Date.now(),
      });
    })();
  }
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  if (message.type === "OPEN_YOUTUBE_PROMPT") {
    void (async () => {
      await openSidePanelForTab(sender.tab);
      await saveHandoff({
        kind: "youtube",
        youtubeUrl: message.payload.youtubeUrl,
        startOffsetSec: message.payload.startOffsetSec,
        endOffsetSec: message.payload.endOffsetSec,
        title: message.payload.title,
        autoRun: message.payload.autoRun ?? true,
        createdAt: Date.now(),
      });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === "OPEN_FIX_PROMPT") {
    void (async () => {
      await openSidePanelForTab(sender.tab);
      await saveHandoff({
        kind: "fix",
        promptText: message.payload.promptText,
        sourceHost: message.payload.sourceHost,
        createdAt: Date.now(),
      });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === "OPEN_SIDE_PANEL") {
    void (async () => {
      await openSidePanelForTab(sender.tab);
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});

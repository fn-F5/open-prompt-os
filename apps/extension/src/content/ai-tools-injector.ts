import {
  findActivePromptInput,
  readPromptInputText,
  writePromptInputText,
} from "../lib/dom-editor.js";
import type { ExtensionMessage } from "../lib/messages.js";

const PILL_ID = "opos-ai-tools-floating-pill";

function safeSendMessage(msg: ExtensionMessage): void {
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {
      // Extension was reloaded while tab was open
    });
  } catch {
    // Extension context invalidated after reload — ignore cleanly
  }
}

function injectFloatingPill(): void {
  if (document.getElementById(PILL_ID)) return;

  const container = document.createElement("div");
  container.id = PILL_ID;
  Object.assign(container.style, {
    position: "fixed",
    right: "16px",
    bottom: "18px",
    zIndex: "2147483640",
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "4px",
    borderRadius: "9999px",
    background: "rgba(17, 19, 24, 0.92)",
    border: "1px solid rgba(255, 255, 255, 0.14)",
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
    backdropFilter: "blur(8px)",
    fontFamily: "Inter, system-ui, sans-serif",
  });

  const fixBtn = document.createElement("button");
  fixBtn.type = "button";
  fixBtn.textContent = "✦ Fix My Prompt";
  fixBtn.title = "Send your current draft to Open Prompt OS Fix My Prompt";
  Object.assign(fixBtn.style, {
    border: "none",
    borderRadius: "9999px",
    padding: "6px 12px",
    background: "linear-gradient(135deg, #f97316 0%, #ea580c 100%)",
    color: "#ffffff",
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
  });
  fixBtn.addEventListener("click", () => {
    const inputEl = findActivePromptInput(document);
    const promptText = readPromptInputText(inputEl);
    if (promptText) {
      safeSendMessage({
        type: "OPEN_FIX_PROMPT",
        payload: { promptText, sourceHost: window.location.hostname },
      });
    } else {
      safeSendMessage({ type: "OPEN_SIDE_PANEL" });
    }
  });

  const panelBtn = document.createElement("button");
  panelBtn.type = "button";
  panelBtn.textContent = "Library";
  panelBtn.title = "Open Open Prompt OS Side Panel";
  Object.assign(panelBtn.style, {
    border: "none",
    borderRadius: "9999px",
    padding: "6px 10px",
    background: "transparent",
    color: "#e5e7eb",
    fontSize: "12px",
    fontWeight: "500",
    cursor: "pointer",
  });
  panelBtn.addEventListener("click", () => {
    safeSendMessage({ type: "OPEN_SIDE_PANEL" });
  });

  container.appendChild(fixBtn);
  container.appendChild(panelBtn);
  document.body.appendChild(container);
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === "INSERT_INTO_ACTIVE_TAB") {
    const el = findActivePromptInput(document);
    const ok = writePromptInputText(el, message.payload.text, message.payload.mode ?? "replace");
    sendResponse({ ok });
    return false;
  }

  if (message.type === "CAPTURE_ACTIVE_INPUT") {
    const el = findActivePromptInput(document);
    const text = readPromptInputText(el);
    sendResponse({ ok: Boolean(text), text, host: window.location.hostname });
    return false;
  }

  return false;
});

if (document.body) {
  injectFloatingPill();
} else {
  window.addEventListener("DOMContentLoaded", injectFloatingPill);
}

/**
 * Finds the active prompt input element on ChatGPT, Claude, Gemini, Veo/Flow, Sora, or Runway.
 */
export function findActivePromptInput(doc: Document = document): HTMLElement | null {
  const selectors = [
    // ChatGPT
    "#prompt-textarea",
    'div[contenteditable="true"][id="prompt-textarea"]',
    // Claude
    'div.ProseMirror[contenteditable="true"]',
    // Gemini
    'div.ql-editor[contenteditable="true"]',
    'rich-textarea div[contenteditable="true"]',
    // Generic AI tools (Sora, Veo, Runway)
    'textarea[placeholder*="prompt" i]',
    'textarea[placeholder*="describe" i]',
    'textarea[placeholder*="message" i]',
    'div[contenteditable="true"][role="textbox"]',
    "textarea",
  ];

  for (const selector of selectors) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el) {
      const style = typeof window !== "undefined" ? window.getComputedStyle(el) : null;
      if (!style || (style.display !== "none" && style.visibility !== "hidden")) {
        return el;
      }
    }
  }
  return null;
}

export function readPromptInputText(el: HTMLElement | null): string {
  if (!el) return "";
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return el.value.trim();
  }
  return (el.innerText || el.textContent || "").trim();
}

export function writePromptInputText(
  el: HTMLElement | null,
  text: string,
  mode: "replace" | "append" = "replace",
): boolean {
  if (!el) return false;
  const cleanText = text.trim();
  if (!cleanText) return false;

  el.focus();

  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const nextValue =
      mode === "append" && el.value.trim() ? `${el.value.trim()}\n\n${cleanText}` : cleanText;

    // Trigger React's controlled input setter when present
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(el, nextValue);
    } else {
      el.value = nextValue;
    }

    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  if (el.isContentEditable) {
    const current = (el.innerText || el.textContent || "").trim();
    const nextValue = mode === "append" && current ? `${current}\n\n${cleanText}` : cleanText;
    el.textContent = nextValue;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: nextValue }));
    return true;
  }

  return false;
}

import { Button } from "@open-prompt-os/ui-web";
import { ChevronDown, ExternalLink } from "lucide-react";
import * as React from "react";
import { type DispatchTarget, dispatchPrompt } from "../../lib/dispatch.js";

export interface CopyToDropdownProps {
  readonly prompt: string;
  readonly disabled?: boolean;
}

const COPY_TO_TARGETS: ReadonlyArray<{
  readonly target: Exclude<DispatchTarget, "clipboard">;
  readonly label: string;
}> = [
  { target: "chatgpt", label: "ChatGPT" },
  { target: "gemini", label: "Gemini" },
  { target: "claude", label: "Claude" },
  { target: "grok", label: "Grok" },
];

/**
 * Dropdown button that reveals ChatGPT, Gemini, Claude, and Grok dispatch targets on hover
 * (as well as click/keyboard), copies the prompt to clipboard, and opens the selected AI app.
 */
export function CopyToDropdown({ prompt, disabled }: CopyToDropdownProps) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const closeTimerRef = React.useRef<number | null>(null);
  const menuId = React.useId();

  const isDisabled = Boolean(disabled) || !prompt.trim();

  const clearCloseTimer = React.useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openMenu = React.useCallback(() => {
    if (isDisabled) return;
    clearCloseTimer();
    setOpen(true);
  }, [clearCloseTimer, isDisabled]);

  const scheduleClose = React.useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 120);
  }, [clearCloseTimer]);

  React.useEffect(() => {
    return () => {
      clearCloseTimer();
    };
  }, [clearCloseTimer]);

  React.useEffect(() => {
    if (isDisabled && open) {
      clearCloseTimer();
      setOpen(false);
    }
  }, [clearCloseTimer, isDisabled, open]);

  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        clearCloseTimer();
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        clearCloseTimer();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [clearCloseTimer, open]);

  return (
    <div
      ref={containerRef}
      className="relative inline-block"
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          clearCloseTimer();
          setOpen(false);
        }
      }}
    >
      <Button
        ref={triggerRef}
        variant="secondary"
        size="sm"
        disabled={isDisabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          clearCloseTimer();
          setOpen((prev) => !prev);
        }}
      >
        <span>Copy to</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </Button>

      {open && !isDisabled ? (
        <div className="absolute left-0 top-full pt-1.5 z-50 min-w-[168px]">
          <div
            id={menuId}
            role="menu"
            aria-label="Copy to AI app"
            className="rounded-xl bg-[var(--surface-1)] border border-[var(--separator-strong)] shadow-lg py-1.5"
          >
            {COPY_TO_TARGETS.map((item) => (
              <button
                key={item.target}
                type="button"
                role="menuitem"
                onClick={() => {
                  clearCloseTimer();
                  setOpen(false);
                  void dispatchPrompt(item.target, prompt);
                }}
                className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] transition-colors focus-ring cursor-pointer"
              >
                <span>{item.label}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

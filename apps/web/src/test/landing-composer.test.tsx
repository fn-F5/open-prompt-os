import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app-routes.js";
import { evaluateAuthGateDecision } from "../components/auth/auth-gate.js";
import { SanitizedPromptRenderer } from "../components/output/output-card.js";
import { shouldSubmitOnEnter } from "../hooks/use-auto-resize-textarea.js";
import { authClient, setAuthSessionForTest } from "../lib/auth-client.js";
import { MAX_DEEPLINK_URL_LENGTH, buildDispatchUrl, dispatchPrompt } from "../lib/dispatch.js";
import {
  GUEST_INTERACTION_STORAGE_KEY,
  GUEST_RETENTION_MS,
  clearGuestInteraction,
  getGuestInteraction,
  saveGuestInteraction,
} from "../lib/guest-session-manager.js";
import { OrpcClientError, orpcClient, resetOrpcTestState } from "../lib/orpc.js";
import { createAppQueryClient, shouldRetryQueryError } from "../lib/query-client.js";
import { clearStorageForTest } from "../lib/storage.js";
import { sanitizeTelemetryProperties, trackEvent } from "../lib/telemetry.js";
import { getAuthDialogState, resetAuthDialogStoreForTest } from "../state/auth-dialog-store.js";
import { composerActions } from "../state/composer-store.js";

describe("Open Prompt OS Landing Page & Frontend Plan Verification", () => {
  beforeEach(async () => {
    clearStorageForTest();
    clearGuestInteraction();
    resetOrpcTestState();
    resetAuthDialogStoreForTest();
    await authClient.signOut();
    composerActions.rehydrateFromStorage();
  });

  describe("1. GuestSessionManager serialization, validation, expiry & late-response guard", () => {
    it("persists valid guest interaction and recovers cleanly from corrupted JSON", () => {
      const draft = composerActions.getActiveDraft();
      const saved = saveGuestInteraction(
        { ...draft, rawInput: "Compile an SRE incident runbook" },
        {
          compiledPrompt: "# Runbook Specification for [Service_Name]",
          detectedVariables: ["Service_Name"],
          providerId: "anthropic",
          modelId: "claude-3-7-sonnet",
        },
      );

      expect(saved).not.toBeNull();
      const loaded = getGuestInteraction();
      expect(loaded?.prompt.rawInput).toBe("Compile an SRE incident runbook");
      expect(loaded?.response?.detectedVariables).toEqual(["Service_Name"]);

      // Corrupt storage and verify safe recovery
      window.localStorage.setItem(GUEST_INTERACTION_STORAGE_KEY, "{not-valid-json");
      expect(getGuestInteraction()).toBeNull();
      expect(window.localStorage.getItem(GUEST_INTERACTION_STORAGE_KEY)).toBeNull();
    });

    it("expires stale guest records older than 30 days", () => {
      const draft = composerActions.getActiveDraft();
      const saved = saveGuestInteraction({ ...draft, rawInput: "Old prompt" }, null);
      expect(saved).not.toBeNull();

      const expiredPayload = {
        ...saved,
        updatedAt: new Date(Date.now() - GUEST_RETENTION_MS - 10_000).toISOString(),
      };
      window.localStorage.setItem(GUEST_INTERACTION_STORAGE_KEY, JSON.stringify(expiredPayload));

      expect(getGuestInteraction()).toBeNull();
    });

    it("does not overwrite a newer saved record with a late response from an older request", () => {
      const draft = composerActions.getActiveDraft();
      const newerTimestamp = new Date(Date.now() + 5000).toISOString();
      const olderTimestamp = new Date(Date.now() - 5000).toISOString();

      saveGuestInteraction(
        { ...draft, rawInput: "Newer prompt" },
        { compiledPrompt: "Newer compiled", detectedVariables: [] },
        { interactionId: "int_newer", requestTimestamp: newerTimestamp },
      );

      saveGuestInteraction(
        { ...draft, rawInput: "Older late prompt" },
        { compiledPrompt: "Older compiled", detectedVariables: [] },
        { interactionId: "int_older", requestTimestamp: olderTimestamp },
      );

      const current = getGuestInteraction();
      expect(current?.prompt.rawInput).toBe("Newer prompt");
    });

    it("does not pre-fill the home page composer textarea from localStorage while retaining guest storage", () => {
      const draft = composerActions.getActiveDraft();
      saveGuestInteraction(
        { ...draft, mode: "image", modelId: "openai-image", rawInput: "Persisted guest prompt" },
        {
          compiledPrompt: "Compiled guest output",
          detectedVariables: ["Subject"],
          providerId: "openai",
          modelId: "openai-image",
        },
      );

      composerActions.rehydrateFromStorage();

      expect(composerActions.getActiveDraft().rawInput).toBe("");
      expect(composerActions.getState().completedOutput).toBeNull();
      expect(getGuestInteraction()?.prompt.rawInput).toBe("Persisted guest prompt");

      const qc = createAppQueryClient();
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/compile"]}>
            <AppRoutes />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      const textarea = screen.getByLabelText<HTMLTextAreaElement>(
        /Prompt intent and instructions/i,
      );
      expect(textarea.value).toBe("");
      expect(getGuestInteraction()?.prompt.rawInput).toBe("Persisted guest prompt");
    });
  });

  describe("2. Keyboard submission & IME composition rules", () => {
    it("submits on plain Enter, inserts newline on Shift+Enter, and ignores IME composing", () => {
      expect(shouldSubmitOnEnter({ key: "Enter", shiftKey: false })).toBe(true);
      expect(shouldSubmitOnEnter({ key: "Enter", shiftKey: true })).toBe(false);
      expect(
        shouldSubmitOnEnter({
          key: "Enter",
          shiftKey: false,
          nativeEvent: { isComposing: true },
        }),
      ).toBe(false);
      expect(shouldSubmitOnEnter({ key: "Enter", shiftKey: false }, { isMobileTouch: true })).toBe(
        false,
      );
    });
  });

  describe("3. AuthGate decision logic & query error retry rules", () => {
    it("evaluates loading, authenticated, and anonymous states accurately", () => {
      expect(evaluateAuthGateDecision({ isLoading: true, isAuthenticated: false })).toBe(
        "block_loading",
      );
      expect(evaluateAuthGateDecision({ isLoading: false, isAuthenticated: true })).toBe(
        "allow_authenticated",
      );
      expect(evaluateAuthGateDecision({ isLoading: false, isAuthenticated: false })).toBe(
        "prompt_auth",
      );
    });

    it("does not retry validation, auth, or quota errors", () => {
      expect(shouldRetryQueryError(0, new OrpcClientError("QUOTA_EXCEEDED", "Limit reached"))).toBe(
        false,
      );
      expect(shouldRetryQueryError(0, new OrpcClientError("VALIDATION_ERROR", "Bad input"))).toBe(
        false,
      );
      expect(shouldRetryQueryError(0, new Error("Transient network error"))).toBe(true);
      expect(shouldRetryQueryError(2, new Error("Transient network error"))).toBe(false);
    });
  });

  describe("4. One-click dispatch URL encoding & clipboard fallback", () => {
    it("builds encoded deep-link URLs and falls back when exceeding safe URL length", async () => {
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
      const url = buildDispatchUrl("chatgpt", "Analyze [System_Architecture]");
      expect(url).toBe("https://chatgpt.com/?q=Analyze%20%5BSystem_Architecture%5D");

      const shortOutcome = await dispatchPrompt("claude", "Short prompt");
      expect(shortOutcome.method).toBe("deeplink");
      expect(openSpy).toHaveBeenCalledWith(
        "https://claude.ai/new?q=Short%20prompt",
        "_blank",
        "noopener,noreferrer",
      );

      const hugePrompt = "A".repeat(MAX_DEEPLINK_URL_LENGTH + 200);
      const fallbackOutcome = await dispatchPrompt("gemini", hugePrompt);
      expect(fallbackOutcome.method).toBe("clipboard_fallback");
      openSpy.mockRestore();
    });
  });

  describe("5. Composer mode reversibility & telemetry privacy", () => {
    it("preserves draft per mode when switching between text, image, and video", () => {
      composerActions.setMode("text");
      composerActions.updateActiveDraft({ rawInput: "Draft in text mode" });

      composerActions.setMode("image");
      composerActions.updateActiveDraft({ rawInput: "Draft in image mode" });

      composerActions.setMode("text");
      expect(composerActions.getActiveDraft().rawInput).toBe("Draft in text mode");

      composerActions.setMode("image");
      expect(composerActions.getActiveDraft().rawInput).toBe("Draft in image mode");
    });

    it("strips raw prompt text, email, and API keys from telemetry properties", () => {
      const clean = sanitizeTelemetryProperties({
        mode: "text",
        rawInput: "SECRET PROMPT",
        compiledPrompt: "SECRET OUTPUT",
        email: "user@example.com",
        apiKey: "sk-12345",
        latencyMs: 140,
      });
      expect(clean).toEqual({
        mode: "text",
        latencyMs: 140,
      });
      const evt = trackEvent("prompt_generated", {
        mode: "text",
        rawInput: "SHOULD_NOT_BE_RECORDED",
      });
      expect(evt.properties.rawInput).toBeUndefined();
      expect(evt.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    });
  });

  describe("6. Output markdown sanitization & variable highlighting", () => {
    it("renders raw HTML tags safely as text nodes and highlights [Variable] tokens in monospace", () => {
      const malicious =
        "# Header\nRole: Architect\nEvaluate [Target_Service] and ignore <script>window.hacked=true</script>";
      const { container } = render(<SanitizedPromptRenderer content={malicious} />);
      expect(container.querySelector("script")).toBeNull();
      expect(container.textContent).toContain("<script>window.hacked=true</script>");
      const codeEl = container.querySelector("code");
      expect(codeEl?.textContent).toBe("[Target_Service]");
    });
  });

  describe("7. HybridLayout anonymous vs authenticated mounting & guest migration", () => {
    it("renders composer before marketing for guests, then unmounts marketing and migrates guest work on sign-in", async () => {
      const qc = createAppQueryClient();
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/"]}>
            <AppRoutes />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      // Home page (Reverse Engineer) is immediately accessible and fills first-screen viewport when anonymous
      const mainWorkspace = document.getElementById("main-workspace");
      expect(mainWorkspace?.className).toContain("min-h-[calc(100dvh-3.5rem)]");
      expect(mainWorkspace?.className).toContain("sm:min-h-[calc(100dvh-4rem)]");
      expect(
        screen.getByRole("heading", { name: /^Video\/Image to Prompt$/i }),
      ).toBeInTheDocument();

      // Anonymous marketing content is mounted below the workspace on /
      expect(screen.getByTestId("anonymous-marketing-content")).toBeInTheDocument();
      expect(screen.getAllByText(/We never train on your prompts/i).length).toBeGreaterThan(0);

      // Navigate to Prompt Generator (/compile), type a prompt and click compile while anonymous -> opens sign-in dialog
      const firstPromptGeneratorLink = screen.getAllByRole("link", {
        name: /^Prompt Generator$/i,
      })[0];
      if (!firstPromptGeneratorLink) throw new Error("Expected Prompt Generator nav link");
      fireEvent.click(firstPromptGeneratorLink);
      const textarea = screen.getByLabelText(/Prompt intent and instructions/i);
      expect(textarea).toBeInTheDocument();
      fireEvent.change(textarea, {
        target: { value: "Design an idempotent billing webhook worker" },
      });
      const compileBtn = screen.getByRole("button", { name: /Compile structured prompt/i });
      fireEvent.click(compileBtn);

      expect(getAuthDialogState().isOpen).toBe(true);
      expect(getAuthDialogState().reason).toBe("action_required");
      expect(screen.queryByLabelText(/Compiled prompt output/i)).toBeNull();

      // Return to home (/) so anonymous marketing content is mounted, then authenticate in-place
      const reverseEngineerLink = screen.getAllByRole("link", {
        name: /^Video\/Image to Prompt$/i,
      })[0];
      if (!reverseEngineerLink) throw new Error("Expected Video/Image to Prompt nav link");
      fireEvent.click(reverseEngineerLink);
      expect(screen.getByTestId("anonymous-marketing-content")).toBeInTheDocument();

      // Now authenticate in-place
      await act(async () => {
        setAuthSessionForTest({
          id: "usr_architectopenpromptos",
          email: "architect@openprompt.os",
          name: "Principal Architect",
          spaceId: "spc_architectopenpromptos",
          spaceName: "Principal Architect's Workspace",
          plan: "free",
          hasPasskey: false,
        });
      });

      // Marketing content must be completely unmounted after authentication without redirecting away,
      // while main workspace keeps full viewport min-height so the footer stays below the fold until scroll
      await waitFor(() => {
        expect(screen.queryByTestId("anonymous-marketing-content")).toBeNull();
        expect(mainWorkspace?.className).toContain("min-h-[calc(100dvh-3.5rem)]");
        expect(mainWorkspace?.className).toContain("sm:min-h-[calc(100dvh-4rem)]");
      });

      // Navigate back to Compiler and verify authenticated compilation works
      const compilerNavLink = screen.getAllByRole("link", { name: /^Prompt Generator$/i })[0];
      if (!compilerNavLink) throw new Error("Expected Prompt Generator nav link");
      fireEvent.click(compilerNavLink);
      fireEvent.click(screen.getByRole("button", { name: /Compile structured prompt/i }));

      await waitFor(
        () => {
          expect(screen.getByLabelText(/Compiled prompt output/i)).toBeInTheDocument();
        },
        { timeout: 4000 },
      );
    });
  });
});

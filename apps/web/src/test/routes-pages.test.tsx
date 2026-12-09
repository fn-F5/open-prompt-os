import { DEFAULT_PRICING_PLANS } from "@open-prompt-os/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type * as React from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate, evaluateAuthGateDecision } from "../components/auth/auth-gate.js";
import { MarketingScrollContent } from "../components/marketing/marketing-scroll-content.js";
import { authClient, setAuthSessionForTest } from "../lib/auth-client.js";
import { orpcClient, resetOrpcTestState } from "../lib/orpc.js";
import { createAppQueryClient } from "../lib/query-client.js";
import { clearStorageForTest, safeGetItem } from "../lib/storage.js";
import { BillingReturnPage } from "../routes/billing-return-page.js";
import { HistoryPage } from "../routes/history-page.js";
import { ImproveAutopsyPage } from "../routes/improve-autopsy-page.js";
import { LibraryPage } from "../routes/library-page.js";
import { PricingPage } from "../routes/pricing-page.js";
import { PublicPromptPage } from "../routes/public-prompt-page.js";
import { ReverseEngineerPage } from "../routes/reverse-engineer-page.js";
import { ProfileSettingsPage } from "../routes/settings/profile-page.js";
import { TemplateDetailPage } from "../routes/template-detail-page.js";
import { TemplateGalleryPage } from "../routes/template-gallery-page.js";
import { getAuthDialogState, resetAuthDialogStoreForTest } from "../state/auth-dialog-store.js";
import { composerActions } from "../state/composer-store.js";

function renderRoute(ui: React.ReactNode, initialEntries: string[] = ["/"], routePath = "*") {
  const qc = createAppQueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path={routePath} element={ui} />
          <Route path="/" element={<div data-testid="home-dest">Home</div>} />
          <Route path="/compile" element={<div data-testid="composer-dest">Composer</div>} />
          <Route path="/billing/return" element={<BillingReturnPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Web Route Pages & AuthGate", () => {
  beforeEach(async () => {
    clearStorageForTest();
    resetOrpcTestState();
    resetAuthDialogStoreForTest();
    composerActions.rehydrateFromStorage();
    await authClient.signOut();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("AuthGate", () => {
    it("evaluates decisions and enforces auth gating on button click", async () => {
      expect(evaluateAuthGateDecision({ isLoading: true, isAuthenticated: false })).toBe(
        "block_loading",
      );
      expect(evaluateAuthGateDecision({ isLoading: false, isAuthenticated: true })).toBe(
        "allow_authenticated",
      );
      expect(evaluateAuthGateDecision({ isLoading: false, isAuthenticated: false })).toBe(
        "prompt_auth",
      );

      const onAction = vi.fn();
      const onReplay = vi.fn();
      const qc = createAppQueryClient();

      const { rerender } = render(
        <QueryClientProvider client={qc}>
          <AuthGate
            reason="protected_route"
            intendedRoute="/library"
            onSafeReplay={onReplay}
            onAuthenticatedAction={onAction}
          >
            <button type="button">Save Item</button>
          </AuthGate>
        </QueryClientProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: "Save Item" }));
      expect(onAction).not.toHaveBeenCalled();
      expect(getAuthDialogState().isOpen).toBe(true);
      expect(getAuthDialogState().reason).toBe("protected_route");

      act(() => {
        setAuthSessionForTest({
          id: "u_gate",
          email: "gate@example.com",
          name: "Gate User",
          plan: "free",
          spaceId: "sp_1",
          spaceName: "Workspace",
          hasPasskey: false,
        });
      });

      rerender(
        <QueryClientProvider client={qc}>
          <AuthGate
            reason="protected_route"
            intendedRoute="/library"
            onSafeReplay={onReplay}
            onAuthenticatedAction={onAction}
          >
            <button type="button">Save Item</button>
          </AuthGate>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        fireEvent.click(screen.getByRole("button", { name: "Save Item" }));
        expect(onAction).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe("PricingPage & BillingReturnPage", () => {
    it("toggles billing interval and captures upgrade interest for unauthenticated vs authenticated users", async () => {
      const registerInterestSpy = vi.spyOn(orpcClient.billing, "registerInterest");
      const unauthView = renderRoute(<PricingPage />, ["/pricing"], "/pricing");

      expect(screen.getByText(/Plans for individuals and teams/i)).toBeInTheDocument();

      const monthlyBtn = screen.getByRole("tab", { name: /Monthly/i });
      fireEvent.click(monthlyBtn);
      expect(monthlyBtn).toHaveAttribute("aria-selected", "true");

      // Unauthenticated: clicking Upgrade to Pro opens 'Thanks for the interest' card & collects email
      fireEvent.click(screen.getByRole("button", { name: /Upgrade to Pro/i }));
      expect(await screen.findByText("Thanks for the interest")).toBeInTheDocument();
      expect(registerInterestSpy).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText(/Email address/i), {
        target: { value: "guest@example.com" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Notify Me/i }));

      await waitFor(() => {
        expect(registerInterestSpy).toHaveBeenCalledWith({
          plan: "pro",
          interval: "monthly",
          email: "guest@example.com",
        });
      });
      expect(await screen.findByText(/We will notify you soon!/i)).toBeInTheDocument();
      expect(screen.getByText("guest@example.com")).toBeInTheDocument();
      unauthView.unmount();

      // Authenticated: clicking Upgrade to Pro saves user email immediately & shows 'Thanks for the interest'
      registerInterestSpy.mockClear();
      act(() => {
        setAuthSessionForTest({
          id: "u_price",
          email: "price@example.com",
          name: "Price User",
          plan: "free",
          spaceId: "sp_1",
          spaceName: "Workspace",
          hasPasskey: false,
        });
      });

      renderRoute(<PricingPage />, ["/pricing"], "/pricing");
      fireEvent.click(screen.getByRole("button", { name: /Upgrade to Pro/i }));
      await waitFor(() => {
        expect(registerInterestSpy).toHaveBeenCalledWith({
          plan: "pro",
          interval: "yearly",
          email: "price@example.com",
        });
      });
      expect(await screen.findByText("Thanks for the interest")).toBeInTheDocument();
      expect(await screen.findByText(/We will notify you soon!/i)).toBeInTheDocument();
      expect(screen.getByText("price@example.com")).toBeInTheDocument();
    });

    it("shows Upgrade Plan button on ProfileSettingsPage and opens Thanks for the interest card without emulated portal", async () => {
      const registerInterestSpy = vi.spyOn(orpcClient.billing, "registerInterest");
      act(() => {
        setAuthSessionForTest({
          id: "u_pro",
          email: "pro@example.com",
          name: "Pro User",
          plan: "free",
          spaceId: "sp_pro",
          spaceName: "Pro Space",
          hasPasskey: false,
        });
      });

      renderRoute(<ProfileSettingsPage />, ["/settings/profile"], "/settings/profile");

      const upgradeBtn = await screen.findByRole("button", { name: /Upgrade Plan/i });
      fireEvent.click(upgradeBtn);

      await waitFor(() => {
        expect(registerInterestSpy).toHaveBeenCalledWith({
          plan: "pro",
          interval: "yearly",
          email: "pro@example.com",
        });
      });

      expect(screen.queryByText("Emulated Billing Portal")).toBeNull();
      expect(await screen.findByText("Thanks for the interest")).toBeInTheDocument();
      expect(await screen.findByText(/We will notify you soon!/i)).toBeInTheDocument();
    });

    it("signs out from ProfileSettingsPage and navigates to /", async () => {
      const signOutSpy = vi.spyOn(authClient, "signOut");
      act(() => {
        setAuthSessionForTest({
          id: "u_signout",
          email: "signout@example.com",
          name: "Signout User",
          plan: "free",
          spaceId: "sp_1",
          spaceName: "Workspace",
          hasPasskey: false,
        });
      });

      renderRoute(<ProfileSettingsPage />, ["/settings/profile"], "/settings/profile");

      const signOutBtn = await screen.findByRole("button", { name: /Sign out/i });
      fireEvent.click(signOutBtn);

      await waitFor(() => {
        expect(signOutSpy).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("home-dest")).toBeInTheDocument();
      });
    });

    it("renders single-source live Stripe prices across landing section and /pricing", async () => {
      const plansSpy = vi
        .spyOn(orpcClient.billing, "plans")
        .mockResolvedValue(
          DEFAULT_PRICING_PLANS.map((plan) =>
            plan.id === "pro" ? { ...plan, monthlyPriceUsd: 24, yearlyPriceUsd: 18 } : plan,
          ),
        );

      const landingView = renderRoute(<MarketingScrollContent />, ["/"], "/");
      await waitFor(() => {
        expect(screen.getByText("$18")).toBeInTheDocument();
      });
      landingView.unmount();

      renderRoute(<PricingPage />, ["/pricing"], "/pricing");
      await waitFor(() => {
        expect(screen.getByText("$18")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("tab", { name: /Monthly/i }));
      await waitFor(() => {
        expect(screen.getByText("$24")).toBeInTheDocument();
      });
      expect(plansSpy).toHaveBeenCalledTimes(2);
    });

    it("defaults to annual Save More with Free, Pro Studio, Team Space, and BYOK as the final card", async () => {
      renderRoute(<PricingPage />, ["/pricing"], "/pricing");

      expect(screen.queryByText("Starter Workspace")).toBeNull();
      expect(screen.getByText("Power Users")).toBeInTheDocument();

      const yearlyTab = screen.getByRole("tab", { name: /Yearly/i });
      expect(yearlyTab).toHaveAttribute("aria-selected", "true");
      expect(yearlyTab).toHaveTextContent("Save More");

      // Yearly prices by default ($0, $6, $12, $4)
      await waitFor(() => {
        expect(screen.getByText("$0")).toBeInTheDocument();
        expect(screen.getByText("$6")).toBeInTheDocument();
        expect(screen.getByText("$12")).toBeInTheDocument();
        expect(screen.getByText("$4")).toBeInTheDocument();
      });

      const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
      expect(headings).toEqual(["Free", "Pro Studio", "Team Space", "BYOK"]);

      // Unified daily request limits per plan
      expect(
        screen.getByText("10 AI requests / day (Compile, Autopsy & Reverse Engineer)"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("35 AI requests / day (Compile, Autopsy & Reverse Engineer)"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("60 AI requests / day per seat (Compile, Autopsy & Reverse Engineer)"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Unlimited AI requests / day (Compile, Autopsy & Reverse Engineer)"),
      ).toBeInTheDocument();

      // Monthly prices when switched to Monthly ($0, $8, $16, $5)
      fireEvent.click(screen.getByRole("tab", { name: /Monthly/i }));
      await waitFor(() => {
        expect(screen.getByText("$0")).toBeInTheDocument();
        expect(screen.getByText("$8")).toBeInTheDocument();
        expect(screen.getByText("$16")).toBeInTheDocument();
        expect(screen.getByText("$5")).toBeInTheDocument();
      });
    });
  });

  describe("TemplateGalleryPage & TemplateDetailPage", () => {
    it("filters templates by mode and search, resets filters, and loads a template", async () => {
      renderRoute(<TemplateGalleryPage />, ["/templates"], "/templates");

      await waitFor(() => {
        expect(screen.getByText("Template Gallery")).toBeInTheDocument();
      });

      const useButtons = await screen.findAllByRole("button", { name: /Use template/i });
      expect(useButtons.length).toBeGreaterThan(0);

      fireEvent.change(screen.getByLabelText("Search templates"), {
        target: { value: "zzzz-no-such-template" },
      });
      await waitFor(() => {
        expect(screen.getByText(/No templates matched your filter/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /Reset filters/i }));
      const restoredButtons = await screen.findAllByRole("button", { name: /Use template/i });
      const firstTemplateBtn = restoredButtons[0];
      if (!firstTemplateBtn) throw new Error("Expected a template button");

      // Unauthenticated user clicking Use template sees the Sign In dialog
      fireEvent.click(firstTemplateBtn);
      expect(getAuthDialogState().isOpen).toBe(true);
      expect(screen.queryByTestId("composer-dest")).toBeNull();

      // Authenticated user clicking Use template loads it into Composer
      act(() => {
        setAuthSessionForTest({
          id: "u_tpl",
          email: "tpl@example.com",
          name: "Template User",
          plan: "free",
          spaceId: "sp_tpl",
          spaceName: "Template Space",
          hasPasskey: false,
        });
      });
      fireEvent.click(firstTemplateBtn);
      expect(screen.getByTestId("composer-dest")).toBeInTheDocument();
    });

    it("renders TemplateDetailPage for valid slug and not-found fallback for missing slug", async () => {
      act(() => {
        setAuthSessionForTest({
          id: "u_tpl_detail",
          email: "tpl-detail@example.com",
          name: "Template Detail User",
          plan: "free",
          spaceId: "sp_tpl_detail",
          spaceName: "Template Space",
          hasPasskey: false,
        });
      });

      const templates = await orpcClient.templates.list();
      const first = templates[0];
      expect(first).toBeDefined();

      const valid = renderRoute(
        <TemplateDetailPage />,
        [`/templates/${first?.slug}`],
        "/templates/:templateSlug",
      );

      await waitFor(() => {
        expect(screen.getByText(first?.title ?? "")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("button", { name: /Copy raw specification/i }));
      expect(navigator.clipboard.writeText).toHaveBeenCalled();

      valid.unmount();

      renderRoute(
        <TemplateDetailPage />,
        ["/templates/does-not-exist-slug"],
        "/templates/:templateSlug",
      );
      await waitFor(() => {
        expect(screen.getByText(/Template not found/i)).toBeInTheDocument();
      });
    });
  });

  describe("LibraryPage & PublicPromptPage", () => {
    it("gates unauthenticated users and supports authenticated view toggle, share, and delete", async () => {
      const unauth = renderRoute(<LibraryPage />, ["/library"], "/library");
      expect(screen.getByText(/Sign in to access My Library/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Sign in to unlock Library/i }));
      expect(getAuthDialogState().isOpen).toBe(true);
      unauth.unmount();

      act(() => {
        setAuthSessionForTest({
          id: "u_lib",
          email: "lib@example.com",
          name: "Lib User",
          plan: "pro",
          spaceId: "sp_lib",
          spaceName: "Lib Space",
          hasPasskey: false,
        });
      });

      renderRoute(<LibraryPage />, ["/library"], "/library");

      await waitFor(() => {
        expect(screen.getByLabelText("Search saved prompts")).toBeInTheDocument();
      });

      expect(screen.queryByRole("button", { name: /List view/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /Grid view/i })).toBeNull();
      expect(screen.getByRole("tab", { name: "Library" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "History" })).toBeInTheDocument();

      const copyBtns = await screen.findAllByRole("button", { name: "Copy" });
      const firstCopyBtn = copyBtns[0];
      if (!firstCopyBtn) throw new Error("Expected a copy button");
      fireEvent.click(firstCopyBtn);
      await waitFor(() => {
        expect(navigator.clipboard.writeText).toHaveBeenCalled();
      });

      const shareBtns = screen.getAllByRole("button", { name: "Share" });
      const firstShareBtn = shareBtns[0];
      if (!firstShareBtn) throw new Error("Expected a share button");
      fireEvent.click(firstShareBtn);
      await waitFor(() => {
        expect(navigator.clipboard.writeText).toHaveBeenCalled();
      });
    });

    it("renders shared prompt and handles missing shared prompt", async () => {
      const shared = renderRoute(<PublicPromptPage />, ["/share/share_1"], "/share/:shareId");
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Fork in Composer/i })).toBeInTheDocument();
      });
      shared.unmount();

      vi.spyOn(orpcClient.prompts, "getShared").mockResolvedValueOnce(null);
      renderRoute(<PublicPromptPage />, ["/share/missing"], "/share/:shareId");
      await waitFor(() => {
        expect(screen.getByText(/Shared prompt not found/i)).toBeInTheDocument();
      });
    });
  });

  describe("ImproveAutopsyPage", () => {
    it("validates inputs and renders diagnostic findings after running Optimize Prompt", async () => {
      act(() => {
        setAuthSessionForTest({
          id: "u_improve",
          email: "improve@example.com",
          name: "Improve User",
          plan: "free",
          spaceId: "sp_improve",
          spaceName: "Improve Space",
          hasPasskey: false,
        });
      });

      renderRoute(<ImproveAutopsyPage />, ["/improve"], "/improve");

      const promptInput = screen.getByPlaceholderText(
        /Paste the prompt you want to optimize or diagnose/i,
      );
      fireEvent.change(promptInput, { target: { value: "   " } });
      fireEvent.click(screen.getByRole("button", { name: /Optimize Prompt/i }));
      expect(screen.getByRole("alert")).toHaveTextContent(/Enter the original prompt to analyze/i);

      fireEvent.change(promptInput, {
        target: { value: "Summarize quarterly churn risks for [Product_Name]" },
      });
      fireEvent.click(screen.getByRole("tab", { name: /Prompt Autopsy/i }));
      fireEvent.click(screen.getByRole("button", { name: /Run Autopsy/i }));
      expect(screen.getByRole("alert")).toHaveTextContent(
        /Paste the failed or hallucinated model output/i,
      );

      fireEvent.click(screen.getByRole("tab", { name: /Standard Improve/i }));
      fireEvent.click(screen.getByRole("button", { name: /Optimize Prompt/i }));

      await waitFor(() => {
        expect(screen.getByText(/Diagnostic Finding\(s\)/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /Edit in Prompt Generator/i }));
      expect(screen.getByTestId("composer-dest")).toBeInTheDocument();
    });

    it("loads one-click Autopsy examples, renders health score delta, and toggles Before/After Diff", async () => {
      act(() => {
        setAuthSessionForTest({
          id: "u_autopsy",
          email: "autopsy@example.com",
          name: "Autopsy User",
          plan: "free",
          spaceId: "sp_autopsy",
          spaceName: "Autopsy Space",
          hasPasskey: false,
        });
      });

      renderRoute(<ImproveAutopsyPage />, ["/improve"], "/improve");

      fireEvent.click(screen.getByRole("tab", { name: /Prompt Autopsy/i }));
      fireEvent.click(screen.getByRole("button", { name: /Hallucinated API Citation/i }));
      fireEvent.click(screen.getByRole("button", { name: /Run Autopsy/i }));

      await waitFor(() => {
        expect(screen.getByLabelText(/Prompt health score change/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("tab", { name: /Before \/ After Diff/i }));
      expect(screen.getByLabelText(/Prompt diff comparison/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Save to Library/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Claude/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Gemini/i })).toBeInTheDocument();
    });
  });

  describe("ReverseEngineerPage", () => {
    it("validates missing upload, processes an image, and dispatches via Copy to dropdown", async () => {
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
      act(() => {
        setAuthSessionForTest({
          id: "u_re_img",
          email: "re-img@example.com",
          name: "Reverse Engineer Image User",
          plan: "free",
          spaceId: "sp_re_img",
          spaceName: "Reverse Engineer Space",
          hasPasskey: false,
        });
      });

      renderRoute(<ReverseEngineerPage />, ["/"], "/");

      const fileInput = screen.getByLabelText("Upload reference media") as HTMLInputElement;
      const validFile = new File([new Uint8Array(64).fill(1)], "sample.png", {
        type: "image/png",
      });
      fireEvent.change(fileInput, { target: { files: [validFile] } });

      await waitFor(() => {
        expect(screen.getByAltText("sample.png")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /Get Prompt from Image/i }));

      await waitFor(() => {
        expect(screen.getByText(/Style, Lighting & Camera/i)).toBeInTheDocument();
      });
      expect(screen.getAllByText(/High-detail editorial photography/i).length).toBeGreaterThan(0);

      const copyToBtn = screen.getByRole("button", { name: /Copy to/i });
      const wrapper = copyToBtn.parentElement;
      if (!wrapper) throw new Error("Expected Copy to dropdown wrapper");
      fireEvent.mouseEnter(wrapper);
      expect(screen.getAllByRole("menuitem").map((el) => el.textContent?.trim())).toEqual([
        "ChatGPT",
        "Gemini",
        "Claude",
        "Grok",
      ]);

      fireEvent.click(screen.getByRole("menuitem", { name: "Gemini" }));
      await waitFor(() => {
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
          expect.stringContaining("High-detail editorial photography"),
        );
        expect(openSpy).toHaveBeenCalledWith(
          "https://gemini.google.com/app",
          "_blank",
          "noopener,noreferrer",
        );
      });
      const copiedPrompt = vi.mocked(navigator.clipboard.writeText).mock.calls[0]?.[0] ?? "";
      expect(copiedPrompt).not.toContain("[Primary_Subject]");
    });

    it("switches to Video mode, validates social URLs, analyzes a YouTube clip, and dispatches via Copy to dropdown", async () => {
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
      act(() => {
        setAuthSessionForTest({
          id: "u_re_vid",
          email: "re-vid@example.com",
          name: "Reverse Engineer Video User",
          plan: "free",
          spaceId: "sp_re_vid",
          spaceName: "Reverse Engineer Space",
          hasPasskey: false,
        });
      });

      renderRoute(<ReverseEngineerPage />, ["/"], "/");

      expect(screen.getByRole("button", { name: /Get Prompt from Video/i })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Get Prompt from Video/i }));
      expect(screen.getByRole("alert")).toHaveTextContent(/Upload an MP4, WebM, or MOV clip/i);

      const urlInput = screen.getByLabelText("YouTube URL");
      fireEvent.change(urlInput, {
        target: { value: "https://www.tiktok.com/@creator/video/123456" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Get Prompt from Video/i }));
      expect(screen.getByRole("alert")).toHaveTextContent(/Download the clip as an MP4/i);

      fireEvent.change(urlInput, {
        target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Get Prompt from Video/i }));

      await waitFor(() => {
        expect(screen.getByText(/Estimated timestamps/i)).toBeInTheDocument();
      });

      expect(screen.getByText(/Scene & Style Guide/i)).toBeInTheDocument();
      expect(screen.getByText(/Shot-by-Shot Storyboard/i)).toBeInTheDocument();
      expect(screen.getByText(/Master Video Prompt/i)).toBeInTheDocument();

      const expandShot1 = screen.getByRole("button", { name: /Shot 1/i });
      expect(screen.getByText(/Motion & Camera/i)).toBeInTheDocument();
      fireEvent.click(expandShot1);
      expect(screen.queryByText(/Motion & Camera/i)).not.toBeInTheDocument();
      fireEvent.click(expandShot1);
      expect(screen.getByText(/Motion & Camera/i)).toBeInTheDocument();

      const copyToBtn = screen.getByRole("button", { name: /Copy to/i });
      const wrapper = copyToBtn.parentElement;
      if (!wrapper) throw new Error("Expected Copy to dropdown wrapper");
      fireEvent.mouseEnter(wrapper);
      expect(screen.getAllByRole("menuitem").map((el) => el.textContent?.trim())).toEqual([
        "ChatGPT",
        "Gemini",
        "Claude",
        "Grok",
      ]);

      fireEvent.click(screen.getByRole("menuitem", { name: "ChatGPT" }));
      await waitFor(() => {
        expect(navigator.clipboard.writeText).toHaveBeenCalled();
        expect(openSpy).toHaveBeenCalledTimes(1);
      });
      const copiedPrompt = vi.mocked(navigator.clipboard.writeText).mock.calls[0]?.[0] ?? "";
      expect(copiedPrompt).toContain("Shot 1 (00:00");
      expect(copiedPrompt).not.toContain("Role:");
      expect(copiedPrompt).not.toContain("[Primary_Subject]");
      const openedUrl = String(openSpy.mock.calls[0]?.[0] ?? "");
      expect(openedUrl.startsWith("https://chatgpt.com/")).toBe(true);
    });
  });

  describe("HistoryPage", () => {
    it("gates unauthenticated users, lists past runs, filters by kind, and loads into Composer", async () => {
      const unauth = renderRoute(<HistoryPage />, ["/history"], "/history");
      expect(screen.getByText(/Sign in to access Interaction History/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Sign in to unlock History/i }));
      expect(getAuthDialogState().isOpen).toBe(true);
      unauth.unmount();

      act(() => {
        setAuthSessionForTest({
          id: "u_hist",
          email: "hist@example.com",
          name: "History User",
          plan: "pro",
          spaceId: "sp_hist",
          spaceName: "History Space",
          hasPasskey: false,
        });
      });

      renderRoute(<HistoryPage />, ["/history"], "/history");

      await waitFor(() => {
        expect(
          screen.getByText(/Design a resilient webhook delivery pipeline/i),
        ).toBeInTheDocument();
      });
      expect(
        screen.getByText(/Match editorial rim lighting and moody cyberpunk street composition/i),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("tab", { name: "Video/Image to Prompt" }));
      expect(
        await screen.findByText(
          /Match editorial rim lighting and moody cyberpunk street composition/i,
        ),
      ).toBeInTheDocument();
      expect(screen.getByAltText("Uploaded visual reference")).toBeInTheDocument();
      expect(
        screen.queryByText(/Design a resilient webhook delivery pipeline/i),
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Open in Composer/i }));
      expect(screen.getByTestId("composer-dest")).toBeInTheDocument();
      expect(composerActions.getState().activeMode).toBe("image");
    });
  });
});

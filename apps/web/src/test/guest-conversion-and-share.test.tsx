import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHROME_EXTENSION_URL, MarketingNavbar } from "../components/navigation/navbar.js";
import { authClient, setAuthSessionForTest } from "../lib/auth-client.js";
import { OrpcClientError, orpcClient, resetOrpcTestState } from "../lib/orpc.js";
import { createAppQueryClient } from "../lib/query-client.js";
import { clearStorageForTest } from "../lib/storage.js";
import { PublicPromptPage } from "../routes/public-prompt-page.js";
import { ReverseEngineerPage } from "../routes/reverse-engineer-page.js";
import { getAuthDialogState, resetAuthDialogStoreForTest } from "../state/auth-dialog-store.js";
import { composerActions } from "../state/composer-store.js";

describe("Guest conversion, quota modal, and viral share links", () => {
  const writeTextMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    clearStorageForTest();
    resetOrpcTestState();
    resetAuthDialogStoreForTest();
    composerActions.rehydrateFromStorage();
    await authClient.signOut();
    writeTextMock.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens the quota_limit sign-in modal when a guest exhausts their free Video/Image to Prompt tries", async () => {
    vi.spyOn(orpcClient.prompts, "reverseEngineerVideo").mockRejectedValueOnce(
      new OrpcClientError("QUOTA_EXCEEDED", "Daily guest limit reached."),
    );

    const qc = createAppQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<ReverseEngineerPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText("YouTube URL"), {
      target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Get Prompt from Video" }));

    await waitFor(() => {
      expect(getAuthDialogState()).toMatchObject({
        isOpen: true,
        reason: "quota_limit",
      });
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("creates and copies a public /share/:shareId link when a signed-in user clicks Share Link", async () => {
    act(() => {
      setAuthSessionForTest({
        id: "u_share_creator",
        email: "creator@example.com",
        name: "Creator",
        plan: "free",
        spaceId: "sp_creator",
        spaceName: "Creator Space",
        hasPasskey: false,
      });
    });

    const saveSpy = vi.spyOn(orpcClient.prompts, "save");
    const shareSpy = vi.spyOn(orpcClient.prompts, "share");

    const qc = createAppQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<ReverseEngineerPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText("YouTube URL"), {
      target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Get Prompt from Video" }));

    expect(await screen.findByText(/Master Video Prompt/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Share Link/i }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(shareSpy).toHaveBeenCalledTimes(1);
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining("/share/"));
    });
  });

  it("renders the viral Video/Image to Prompt CTA on PublicPromptPage and navigates to /", async () => {
    act(() => {
      setAuthSessionForTest({
        id: "u_share_author",
        email: "author@example.com",
        name: "Author",
        plan: "free",
        spaceId: "sp_author",
        spaceName: "Author Space",
        hasPasskey: false,
      });
    });

    const saved = await orpcClient.prompts.save({
      title: "Neon Rain Chase Scene",
      rawInput: "Extract cinematic prompt from video",
      compiledPrompt: "Wide anamorphic tracking shot through rain-soaked Tokyo alley...",
      mode: "video",
      framework: "costar",
      modelId: "google-video",
      category: "Motion",
      tags: ["video", "reverse-engineer"],
    });
    const shared = await orpcClient.prompts.share({ id: saved.id });
    await authClient.signOut();

    const qc = createAppQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/share/${shared.shareId}`]}>
          <Routes>
            <Route path="/share/:shareId" element={<PublicPromptPage />} />
            <Route path="/" element={<div data-testid="reverse-engineer-home">Home Studio</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Neon Rain Chase Scene")).toBeInTheDocument();
    expect(
      screen.getByText(/Extract a prompt from your own YouTube clip or image/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Try Free Now/i }));
    expect(await screen.findByTestId("reverse-engineer-home")).toBeInTheDocument();
  });

  it("renders a dismissible Chrome Extension banner at the top of the navbar linking to the Chrome Web Store", () => {
    const qc = createAppQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <MarketingNavbar />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const link = screen.getByRole("link", { name: /Chrome Extension is live/i });
    expect(link).toHaveAttribute("href", CHROME_EXTENSION_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.click(screen.getByRole("button", { name: /Dismiss Chrome Extension banner/i }));
    expect(screen.queryByRole("region", { name: /Chrome Extension announcement/i })).toBeNull();
  });
});

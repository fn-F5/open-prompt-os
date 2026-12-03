import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authClient, setAuthSessionForTest } from "../lib/auth-client.js";
import { orpcClient, resetOrpcTestState } from "../lib/orpc.js";
import { createAppQueryClient } from "../lib/query-client.js";
import { clearStorageForTest } from "../lib/storage.js";
import { ReverseEngineerPage } from "../routes/reverse-engineer-page.js";
import { composerActions } from "../state/composer-store.js";

function renderReverseEngineer(options?: {
  readonly path?: string;
  readonly dedicatedVideoRoute?: boolean;
}) {
  const path = options?.path ?? "/";
  const qc = createAppQueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path={path}
            element={
              <ReverseEngineerPage dedicatedVideoRoute={Boolean(options?.dedicatedVideoRoute)} />
            }
          />
          <Route path="/compile" element={<div data-testid="composer-dest">Composer</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function signInTestUser() {
  act(() => {
    setAuthSessionForTest({
      id: "u_unified_re",
      email: "unified-re@example.com",
      name: "Unified RE User",
      plan: "free",
      spaceId: "sp_unified_re",
      spaceName: "Unified RE Space",
      hasPasskey: false,
    });
  });
}

describe("Unified Video-First Reverse Engineer Studio", () => {
  const writeTextMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    clearStorageForTest();
    resetOrpcTestState();
    composerActions.rehydrateFromStorage();
    await authClient.signOut();
    document.head.innerHTML = "";
    writeTextMock.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("defaults to Video-first mode with zero nested source/upload tabs and hides image-only controls", () => {
    renderReverseEngineer();

    expect(screen.getByText(/Video Mode · Up to 30s/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Public YouTube / Shorts URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Start (sec)")).toBeInTheDocument();
    expect(screen.getByLabelText("End (sec)")).toBeInTheDocument();
    expect(screen.getByLabelText("Target Generator")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reverse Engineer Video/i })).toBeInTheDocument();

    // Progressive disclosure: no legacy nested tab bars or image-only modality toggle on initial load
    expect(screen.queryByRole("tablist", { name: "Source media type" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Video source type" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Target modality" })).toBeNull();
  });

  it("auto-detects dropped images, reveals image output toggle, validates bad formats, and resets cleanly", async () => {
    renderReverseEngineer();

    const fileInput = screen.getByLabelText("Upload reference media") as HTMLInputElement;

    // Unsupported format -> clear error alert
    const badFile = new File(["pdf-bytes"], "brief.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/Unsupported file format/i);

    // Oversized image (>4 MB) -> clear size error
    const bigImage = new File([new Uint8Array(4 * 1024 * 1024 + 10)], "huge.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [bigImage] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/4 MB/i);

    // Valid image -> auto-switches to Image mode and reveals Target modality
    const validImage = new File([new Uint8Array(64).fill(7)], "studio.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [validImage] } });

    expect(await screen.findByAltText("studio.png")).toBeInTheDocument();
    expect(screen.getByText(/Image Mode · Auto-detected/i)).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Target modality" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Public YouTube / Shorts URL")).toBeNull();
    expect(screen.getByRole("button", { name: /Reverse Engineer Image/i })).toBeInTheDocument();

    // Remove resets back to Video-first mode
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByAltText("studio.png")).not.toBeInTheDocument();
    expect(screen.getByText(/Video Mode · Up to 30s/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Public YouTube / Shorts URL")).toBeInTheDocument();
  });

  it("applies coyote-time grace window on dragLeave to prevent dropzone border flicker", () => {
    vi.useFakeTimers();
    renderReverseEngineer();

    const dropSection = screen.getByLabelText("Reference media input");
    const dropZone = dropSection.querySelector("div.border-dashed");
    expect(dropZone).not.toBeNull();
    if (!dropZone) return;

    fireEvent.dragOver(dropZone);
    expect(dropZone.className).toContain("border-[var(--accent-primary)]");

    // Drag leave should NOT immediately drop the highlight within 150ms coyote window
    fireEvent.dragLeave(dropZone);
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(dropZone.className).toContain("border-[var(--accent-primary)]");

    // Re-entering before 150ms cancels the clear
    fireEvent.dragOver(dropZone);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(dropZone.className).toContain("border-[var(--accent-primary)]");

    // Leaving for >150ms clears the active highlight cleanly
    fireEvent.dragLeave(dropZone);
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(dropZone.className).not.toContain("border-[var(--accent-primary)]");
  });

  it("enforces 30s sliding trim window, rejects inverted ranges, and switches model-native export dialects + copies active dialect", async () => {
    signInTestUser();
    renderReverseEngineer();

    const startInput = screen.getByLabelText("Start (sec)") as HTMLInputElement;
    const endInput = screen.getByLabelText("End (sec)") as HTMLInputElement;
    const urlInput = screen.getByLabelText("Public YouTube / Shorts URL");
    const runBtn = screen.getByRole("button", { name: /Reverse Engineer Video/i });

    // Sliding 30s clamp: Start 45 + End 99 -> End clamps to 75
    fireEvent.change(startInput, { target: { value: "45" } });
    fireEvent.change(endInput, { target: { value: "99" } });
    expect(endInput.value).toBe("75");

    // Inverted range rejected
    fireEvent.change(urlInput, {
      target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
    });
    fireEvent.change(startInput, { target: { value: "20" } });
    fireEvent.change(endInput, { target: { value: "10" } });
    fireEvent.click(runBtn);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /End time must be greater than start time/i,
    );

    // Valid trim window -> runs analysis
    fireEvent.change(startInput, { target: { value: "0" } });
    fireEvent.change(endInput, { target: { value: "15" } });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByText(/Master Video Prompt/i)).toBeInTheDocument();
    });

    const dialectTabs = screen.getByRole("tablist", { name: "Export prompt format" });

    // Switch to Sora dialect -> instant reformat + copy uses Sora text
    fireEvent.click(screen.getByRole("tab", { name: "Sora" }));
    expect(dialectTabs).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Temporal Beat Sheet:/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Copy Master Prompt/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining("Temporal Beat Sheet:"));
    });

    // Switch to Runway and Kling / Wan dialects
    fireEvent.click(screen.getByRole("tab", { name: "Runway" }));
    expect(screen.getByText(/Camera Direction:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Kling / Wan" }));
    expect(screen.getByText(/Motion Trajectory:/i)).toBeInTheDocument();
  });

  it("supports Swap Subject remix bar with validation, preset chips, and cinematography-lock re-run", async () => {
    signInTestUser();
    const spy = vi.spyOn(orpcClient.prompts, "reverseEngineerVideo");
    renderReverseEngineer();

    const urlInput = screen.getByLabelText("Public YouTube / Shorts URL");
    fireEvent.change(urlInput, {
      target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Reverse Engineer Video/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Swap Subject, Keep Cinematography/i)).toBeInTheDocument();
    });
    expect(spy).toHaveBeenCalledTimes(1);

    // Empty remix shows validation message without calling API
    fireEvent.click(screen.getByRole("button", { name: /Remix Shot/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Describe the subject or setting/i);
    expect(spy).toHaveBeenCalledTimes(1);

    // Clicking a 1-click preset chip triggers remix with locked cinematography notes
    fireEvent.click(screen.getByRole("button", { name: "Matte black product" }));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(2);
    });
    const secondCallInput = spy.mock.calls[1]?.[0];
    expect(secondCallInput?.focusNotes).toContain("Keep the exact camera movement");
    expect(secondCallInput?.focusNotes).toContain("matte black minimalist espresso machine");
  });

  it("maintains liveness via Stop button abort and never leaves the UI stuck in analyzing state", async () => {
    signInTestUser();
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(orpcClient.prompts, "reverseEngineerVideo").mockImplementation(
      (_input, opts) =>
        new Promise((_resolve, reject) => {
          capturedSignal = opts?.signal;
          opts?.onStage?.("analyzing", "Analyzing frames & camera motion...");
          opts?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    renderReverseEngineer();
    fireEvent.change(screen.getByLabelText("Public YouTube / Shorts URL"), {
      target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Reverse Engineer Video/i }));

    expect(await screen.findByText(/Analyzing frames & camera motion/i)).toBeInTheDocument();
    const stopBtn = screen.getByRole("button", { name: "Stop" });
    fireEvent.click(stopBtn);

    expect(capturedSignal?.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Reverse Engineer Video/i })).not.toBeDisabled();
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders dedicated /video-to-prompt SEO metadata, JSON-LD, and below-the-tool guide", () => {
    renderReverseEngineer({ path: "/video-to-prompt", dedicatedVideoRoute: true });

    expect(
      screen.getByRole("heading", { name: "Video to Prompt Generator", level: 1 }),
    ).toBeInTheDocument();
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://openpromptos.com/video-to-prompt",
    );
    const jsonLdTypes = Array.from(
      document.head.querySelectorAll('script[data-seo-jsonld="true"]'),
    ).map((n) => (JSON.parse(n.textContent || "{}") as { "@type"?: string })["@type"]);
    expect(jsonLdTypes).toEqual([
      "Organization",
      "WebSite",
      "SoftwareApplication",
      "HowTo",
      "FAQPage",
    ]);
    expect(
      screen.getByRole("link", { name: /Read the Reverse Engineering Guide/i }),
    ).toHaveAttribute("href", "/docs/reverse-engineering-prompts");
  });
});

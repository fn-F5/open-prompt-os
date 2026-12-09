import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type * as React from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyToDropdown } from "../components/output/copy-to-dropdown.js";
import { authClient, setAuthSessionForTest } from "../lib/auth-client.js";
import { buildDispatchUrl } from "../lib/dispatch.js";
import { resetOrpcTestState } from "../lib/orpc.js";
import { createAppQueryClient } from "../lib/query-client.js";
import { clearStorageForTest } from "../lib/storage.js";
import { ReverseEngineerPage } from "../routes/reverse-engineer-page.js";
import { resetAuthDialogStoreForTest } from "../state/auth-dialog-store.js";

function renderRoute(ui: React.ReactNode, initialEntries: string[] = ["/"], routePath = "*") {
  const qc = createAppQueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path={routePath} element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const createOpenSpy = () => vi.spyOn(window, "open").mockImplementation(() => null);

describe("CopyToDropdown", () => {
  let openSpy: ReturnType<typeof createOpenSpy>;
  let clipboardWriteText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    openSpy = createOpenSpy();
    clipboardWriteText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboardWriteText },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reveals ChatGPT, Gemini, Claude, and Grok in order on hover, copies to clipboard, and opens each app", async () => {
    const prompt = "Cinematic dolly zoom on a studio timepiece";
    render(<CopyToDropdown prompt={prompt} />);

    const trigger = screen.getByRole("button", { name: /Copy to/i });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    const wrapper = trigger.parentElement;
    if (!wrapper) throw new Error("Expected dropdown wrapper element");

    fireEvent.mouseEnter(wrapper);
    const menu = screen.getByRole("menu", { name: /Copy to AI app/i });
    expect(menu).toBeInTheDocument();

    const items = screen.getAllByRole("menuitem");
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      "ChatGPT",
      "Gemini",
      "Claude",
      "Grok",
    ]);

    const chatGptItem = items[0];
    if (!chatGptItem) throw new Error("Expected ChatGPT menuitem");
    fireEvent.click(chatGptItem);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledWith(prompt);
      expect(openSpy).toHaveBeenCalledWith(
        buildDispatchUrl("chatgpt", prompt),
        "_blank",
        "noopener,noreferrer",
      );
    });

    fireEvent.mouseEnter(wrapper);
    fireEvent.click(screen.getByRole("menuitem", { name: "Gemini" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledTimes(2);
      expect(openSpy).toHaveBeenCalledWith(
        "https://gemini.google.com/app",
        "_blank",
        "noopener,noreferrer",
      );
    });
    expect(buildDispatchUrl("gemini", prompt)).toBe("https://gemini.google.com/app");

    fireEvent.mouseEnter(wrapper);
    fireEvent.click(screen.getByRole("menuitem", { name: "Claude" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledTimes(3);
      expect(openSpy).toHaveBeenCalledWith(
        buildDispatchUrl("claude", prompt),
        "_blank",
        "noopener,noreferrer",
      );
    });

    fireEvent.mouseEnter(wrapper);
    fireEvent.click(screen.getByRole("menuitem", { name: "Grok" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledTimes(4);
      expect(openSpy).toHaveBeenCalledWith(
        buildDispatchUrl("grok", prompt),
        "_blank",
        "noopener,noreferrer",
      );
    });
  });

  it("supports click toggle, Escape close, and disables when prompt is empty", () => {
    const { rerender } = render(<CopyToDropdown prompt="Test prompt" />);
    const trigger = screen.getByRole("button", { name: /Copy to/i });

    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    rerender(<CopyToDropdown prompt="   " />);
    expect(screen.getByRole("button", { name: /Copy to/i })).toBeDisabled();
  });
});

describe("ReverseEngineerPage Copy to dropdown integration", () => {
  let openSpy: ReturnType<typeof createOpenSpy>;
  let clipboardWriteText: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    clearStorageForTest();
    resetOrpcTestState();
    resetAuthDialogStoreForTest();
    await authClient.signOut();
    openSpy = createOpenSpy();
    clipboardWriteText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboardWriteText },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("replaces Edit in Prompt Generator with Copy to dropdown after image reverse engineering", async () => {
    act(() => {
      setAuthSessionForTest({
        id: "u_copy_img",
        email: "copy-img@example.com",
        name: "Copy Image User",
        plan: "free",
        spaceId: "sp_copy_img",
        spaceName: "Copy Image Space",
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

    expect(
      screen.queryByRole("button", { name: /Edit in Prompt Generator/i }),
    ).not.toBeInTheDocument();

    const copyToBtn = screen.getByRole("button", { name: /Copy to/i });
    expect(copyToBtn).toBeInTheDocument();

    const wrapper = copyToBtn.parentElement;
    if (!wrapper) throw new Error("Expected dropdown wrapper element");
    fireEvent.mouseEnter(wrapper);

    expect(screen.getAllByRole("menuitem").map((el) => el.textContent?.trim())).toEqual([
      "ChatGPT",
      "Gemini",
      "Claude",
      "Grok",
    ]);

    fireEvent.click(screen.getByRole("menuitem", { name: "Gemini" }));
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledWith(
        expect.stringContaining("High-detail editorial photography"),
      );
      expect(openSpy).toHaveBeenCalledWith(
        "https://gemini.google.com/app",
        "_blank",
        "noopener,noreferrer",
      );
    });
  });

  it("replaces Edit in Prompt Generator with Copy to dropdown after video reverse engineering", async () => {
    act(() => {
      setAuthSessionForTest({
        id: "u_copy_vid",
        email: "copy-vid@example.com",
        name: "Copy Video User",
        plan: "free",
        spaceId: "sp_copy_vid",
        spaceName: "Copy Video Space",
        hasPasskey: false,
      });
    });

    renderRoute(<ReverseEngineerPage />, ["/"], "/");

    const urlInput = screen.getByLabelText("YouTube URL");
    fireEvent.change(urlInput, {
      target: { value: "https://www.youtube.com/watch?v=jNQXAC9IVRw" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Get Prompt from Video/i }));

    await waitFor(() => {
      expect(screen.getByText(/Master Video Prompt/i)).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("button", { name: /Edit in Prompt Generator/i }),
    ).not.toBeInTheDocument();

    const copyToBtn = screen.getByRole("button", { name: /Copy to/i });
    expect(copyToBtn).toBeInTheDocument();

    const wrapper = copyToBtn.parentElement;
    if (!wrapper) throw new Error("Expected dropdown wrapper element");
    fireEvent.mouseEnter(wrapper);

    expect(screen.getAllByRole("menuitem").map((el) => el.textContent?.trim())).toEqual([
      "ChatGPT",
      "Gemini",
      "Claude",
      "Grok",
    ]);

    fireEvent.click(screen.getByRole("menuitem", { name: "ChatGPT" }));
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledWith(expect.stringContaining("Shot 1 (00:00"));
      expect(openSpy).toHaveBeenCalledTimes(1);
    });
    const chatGptUrl = openSpy.mock.calls[0]?.[0] as string;
    expect(chatGptUrl.startsWith("https://chatgpt.com/")).toBe(true);

    fireEvent.mouseEnter(wrapper);
    fireEvent.click(screen.getByRole("menuitem", { name: "Claude" }));
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledTimes(2);
      expect(openSpy).toHaveBeenCalledTimes(2);
    });
    const claudeUrl = openSpy.mock.calls[1]?.[0] as string;
    expect(claudeUrl.startsWith("https://claude.ai/new")).toBe(true);

    fireEvent.mouseEnter(wrapper);
    fireEvent.click(screen.getByRole("menuitem", { name: "Grok" }));
    await waitFor(() => {
      expect(clipboardWriteText).toHaveBeenCalledTimes(3);
      expect(openSpy).toHaveBeenCalledTimes(3);
    });
    const grokUrl = openSpy.mock.calls[2]?.[0] as string;
    expect(grokUrl.startsWith("https://grok.com/")).toBe(true);
  });
});

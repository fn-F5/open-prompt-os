import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type * as React from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authClient } from "../lib/auth-client.js";
import { resetOrpcTestState } from "../lib/orpc.js";
import { createAppQueryClient } from "../lib/query-client.js";
import { clearStorageForTest } from "../lib/storage.js";
import { ImproveAutopsyPage } from "../routes/improve-autopsy-page.js";
import { ReverseEngineerPage } from "../routes/reverse-engineer-page.js";
import { TemplateGalleryPage } from "../routes/template-gallery-page.js";
import {
  closeAuthDialog,
  getAuthDialogState,
  resetAuthDialogStoreForTest,
} from "../state/auth-dialog-store.js";
import { composerActions } from "../state/composer-store.js";

function renderRoute(ui: React.ReactNode, initialEntries: string[] = ["/"], routePath = "*") {
  const qc = createAppQueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path={routePath} element={ui} />
          <Route path="/compile" element={<div data-testid="composer-dest">Composer</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LLM-only auth gates", () => {
  const originalCreateObjectUrlDesc = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const originalRevokeObjectUrlDesc = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

  beforeEach(async () => {
    clearStorageForTest();
    resetOrpcTestState();
    resetAuthDialogStoreForTest();
    composerActions.rehydrateFromStorage();
    await authClient.signOut();
    closeAuthDialog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCreateObjectUrlDesc) {
      Object.defineProperty(URL, "createObjectURL", originalCreateObjectUrlDesc);
    } else {
      Reflect.deleteProperty(URL, "createObjectURL");
    }
    if (originalRevokeObjectUrlDesc) {
      Object.defineProperty(URL, "revokeObjectURL", originalRevokeObjectUrlDesc);
    } else {
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("allows image selection, drop, and free guest extraction without upfront auth", async () => {
    renderRoute(<ReverseEngineerPage />, ["/"], "/");

    const fileInput = screen.getByLabelText<HTMLInputElement>("Upload reference media");
    const inputClickSpy = vi.spyOn(fileInput, "click").mockImplementation(() => {});

    fireEvent.click(screen.getByRole("button", { name: "Choose Video or Image" }));
    expect(inputClickSpy).toHaveBeenCalledTimes(1);
    expect(getAuthDialogState().isOpen).toBe(false);

    const sampleFile = new File(["fake-png"], "sample.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [sampleFile] } });

    expect(await screen.findByAltText("sample.png")).toBeInTheDocument();
    expect(getAuthDialogState().isOpen).toBe(false);

    // Clear and test drag-and-drop without auth as well
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByAltText("sample.png")).not.toBeInTheDocument();

    const dropSection = screen.getByLabelText("Reference media input");
    const dropZone = dropSection.querySelector("div.border-dashed");
    expect(dropZone).not.toBeNull();
    if (dropZone) {
      fireEvent.drop(dropZone, {
        dataTransfer: { files: [sampleFile] },
      });
    }

    expect(await screen.findByAltText("sample.png")).toBeInTheDocument();
    expect(getAuthDialogState().isOpen).toBe(false);

    // Guests get 2 free tries on Video/Image to Prompt without an upfront sign-in wall
    fireEvent.click(screen.getByRole("button", { name: "Get Prompt from Image" }));
    expect(getAuthDialogState().isOpen).toBe(false);
    expect(await screen.findByText(/Reconstructed Prompt/i)).toBeInTheDocument();

    // Sharing a generated prompt prompts sign-in to save & publish the link
    fireEvent.click(screen.getByRole("button", { name: /Share Link/i }));
    expect(getAuthDialogState()).toMatchObject({
      isOpen: true,
      reason: "save_prompt",
    });
  });

  it("allows video selection, drop, and free guest extraction without upfront auth", async () => {
    const createObjectUrlMock = vi.fn(() => "blob:mock-video-url");
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectUrlMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectUrlMock,
      configurable: true,
      writable: true,
    });

    renderRoute(<ReverseEngineerPage />, ["/"], "/");

    const fileInput = screen.getByLabelText<HTMLInputElement>("Upload reference media");
    const inputClickSpy = vi.spyOn(fileInput, "click").mockImplementation(() => {});

    fireEvent.click(screen.getByRole("button", { name: "Choose Video or Image" }));
    expect(inputClickSpy).toHaveBeenCalledTimes(1);
    expect(getAuthDialogState().isOpen).toBe(false);

    const videoFile = new File(["fake-mp4"], "clip.mp4", { type: "video/mp4" });
    fireEvent.change(fileInput, { target: { files: [videoFile] } });

    expect(await screen.findByText("clip.mp4")).toBeInTheDocument();
    expect(createObjectUrlMock).toHaveBeenCalledWith(videoFile);
    expect(getAuthDialogState().isOpen).toBe(false);

    // Clear and test drag-and-drop without auth as well
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByText("clip.mp4")).not.toBeInTheDocument();

    const dropSection = screen.getByLabelText("Reference media input");
    const dropZone = dropSection.querySelector("div.border-dashed");
    expect(dropZone).not.toBeNull();
    if (dropZone) {
      fireEvent.drop(dropZone, {
        dataTransfer: { files: [videoFile] },
      });
    }

    expect(await screen.findByText("clip.mp4")).toBeInTheDocument();
    expect(getAuthDialogState().isOpen).toBe(false);

    // Guests can run Video to Prompt without hitting an upfront sign-in wall
    fireEvent.click(screen.getByRole("button", { name: "Get Prompt from Video" }));
    expect(getAuthDialogState().isOpen).toBe(false);
    expect(await screen.findByText(/Master Video Prompt/i)).toBeInTheDocument();

    // Sharing a generated video prompt prompts sign-in to save & publish the link
    fireEvent.click(screen.getByRole("button", { name: /Share Link/i }));
    expect(getAuthDialogState()).toMatchObject({
      isOpen: true,
      reason: "save_prompt",
    });
  });

  it("allows 2 shared free guest tries across Optimize Prompt and Prompt Autopsy, then opens quota_limit sign-in on try #3", async () => {
    renderRoute(<ImproveAutopsyPage />, ["/improve"], "/improve");

    fireEvent.click(screen.getByRole("button", { name: "Generic Cold Outreach" }));
    expect(getAuthDialogState().isOpen).toBe(false);
    expect(screen.getByLabelText("Original Prompt")).toHaveValue(
      "Write a cold email to a VP of Engineering pitching our DevOps monitoring tool and ask for a 15 minute call.",
    );

    // Try #1: Optimize Prompt succeeds without upfront sign-in
    fireEvent.click(screen.getByRole("button", { name: "Optimize Prompt" }));
    expect(getAuthDialogState().isOpen).toBe(false);
    expect(await screen.findByLabelText(/Prompt health score change/i)).toBeInTheDocument();

    // Try #2: Prompt Autopsy succeeds without upfront sign-in
    fireEvent.click(screen.getByRole("tab", { name: "Prompt Autopsy" }));
    const symptomButton = screen.getByRole("button", { name: "Hallucinated facts" });
    fireEvent.click(symptomButton);
    expect(symptomButton).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText(/Failed or Hallucinated Model Output/i), {
      target: { value: "The model invented fake pricing tiers and ignored the word count." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run Autopsy" }));
    expect(getAuthDialogState().isOpen).toBe(false);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Run Autopsy" })).not.toBeDisabled();
    });

    // Try #3: Exhausted 2-run shared guest quota -> opens quota_limit sign-in dialog
    fireEvent.click(screen.getByRole("button", { name: "Run Autopsy" }));
    await waitFor(() => {
      expect(getAuthDialogState()).toMatchObject({
        isOpen: true,
        reason: "quota_limit",
      });
    });
  });

  it("gates using a template in TemplateGalleryPage when unauthenticated and does not navigate to /compile", async () => {
    renderRoute(<TemplateGalleryPage />, ["/templates"], "/templates");

    const useButtons = await screen.findAllByRole("button", { name: /^Use template:/i });
    const firstUseButton = useButtons[0];
    expect(firstUseButton).toBeDefined();
    if (firstUseButton) {
      fireEvent.click(firstUseButton);
    }

    expect(getAuthDialogState()).toMatchObject({
      isOpen: true,
      reason: "navbar_signin",
      mode: "signin",
    });
    expect(screen.queryByTestId("composer-dest")).not.toBeInTheDocument();
  });
});

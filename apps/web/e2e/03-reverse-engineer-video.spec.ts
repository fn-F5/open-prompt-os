import {
  FIXTURE_VIDEO_PATH,
  cleanupUser,
  expect,
  resetQuota,
  signInViaAuthDialog,
  test,
} from "./fixtures.js";

test.describe("03 - Video Reverse Engineer (UI Stability, YouTube & MP4 Upload) @smoke", () => {
  const email = `e2e.re.video.${Date.now()}@example.com`;

  test.beforeEach(async ({ request }) => {
    await resetQuota(request);
  });

  test.afterEach(async ({ request }) => {
    await cleanupUser(request, email);
  });

  test("keeps header switcher stable across Image/Video, validates links, analyzes video, and dispatches via Copy to", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    await signInViaAuthDialog(page, request, email);

    // 1. Unified Video-first UI shows YouTube URL input directly without tab switching
    const urlInput = page.getByLabel("YouTube URL");
    await expect(urlInput).toBeVisible();

    // 2. Social link guidance (TikTok -> download MP4 message)
    await urlInput.fill("https://www.tiktok.com/@creator/video/123456");
    await page.getByRole("button", { name: /Get Prompt from Video/i }).click();
    await expect(page.getByRole("alert")).toContainText(/Download the clip as an MP4/i);

    // 3. Valid YouTube URL -> real SSE stream -> Continuity Bible + Shots + Detailed Master Prompt
    const ssePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/prompts/reverse-engineer-video/stream") && res.status() === 200,
    );
    await urlInput.fill("https://www.youtube.com/watch?v=jNQXAC9IVRw");
    await page.getByRole("button", { name: /Get Prompt from Video/i }).click();
    const sseRes = await ssePromise;
    expect(sseRes.headers()["content-type"]).toContain("text/event-stream");

    await expect(page.getByText(/Estimated timestamps/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Scene & Style Guide/i)).toBeVisible();
    await expect(page.getByText(/Shot-by-Shot Storyboard/i)).toBeVisible();
    await expect(page.getByText(/Shot 1 \(00:00/i)).toBeVisible();
    await expect(page.getByText(/Shot 2 \(00:/i)).toBeVisible();

    // Ensure no template boilerplate leaked into Master Video Prompt
    const masterText = await page
      .locator("section[aria-label='Reverse engineered storyboard and prompt'] pre")
      .innerText();
    expect(masterText).not.toContain("Role:");
    expect(masterText).not.toContain("[Primary_Subject]");

    // 4. Local MP4 multipart upload (reset guest quota first)
    await resetQuota(request, "reverse_engineer");
    await page.getByLabel("Upload reference media").setInputFiles(FIXTURE_VIDEO_PATH);
    await expect(page.getByText("sample-2s.mp4")).toBeVisible();

    const uploadPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/prompts/reverse-engineer-video/stream") && res.status() === 200,
    );
    await page.getByRole("button", { name: /Get Prompt from Video/i }).click();
    await uploadPromise;
    await expect(page.getByText(/uploaded studio video clip/i)).toBeVisible({ timeout: 10_000 });

    // 5. Copy to dropdown reveals ChatGPT, Gemini, Claude, and Grok on hover, copies prompt, and opens app
    await page.evaluate(() => {
      const w = window as unknown as {
        __e2eCopied?: string[];
        __e2eOpened?: string[];
      };
      w.__e2eCopied = [];
      w.__e2eOpened = [];
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            w.__e2eCopied?.push(text);
          },
        },
      });
      window.open = ((url?: string | URL) => {
        w.__e2eOpened?.push(String(url ?? ""));
        return null;
      }) as typeof window.open;
    });

    const copyToBtn = page.getByRole("button", { name: /Copy to/i });
    await expect(copyToBtn).toBeVisible();
    await copyToBtn.hover();
    await expect(page.getByRole("menuitem", { name: "ChatGPT" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Gemini" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Claude" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Grok" })).toBeVisible();

    await page.getByRole("menuitem", { name: "Gemini" }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __e2eOpened?: string[] }).__e2eOpened?.[0] ?? "",
        ),
      )
      .toBe("https://gemini.google.com/app");
    const copiedPrompt = await page.evaluate(
      () => (window as unknown as { __e2eCopied?: string[] }).__e2eCopied?.[0] ?? "",
    );
    expect(copiedPrompt).toContain("Shot 1 (00:00");
  });
});

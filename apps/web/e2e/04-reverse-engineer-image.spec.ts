import {
  FIXTURE_IMAGE_PATH,
  cleanupUser,
  expect,
  resetQuota,
  signInViaAuthDialog,
  test,
} from "./fixtures.js";

test.describe("04 - Image Reverse Engineer Regression @smoke", () => {
  const email = `e2e.re.image.${Date.now()}@example.com`;

  test.beforeEach(async ({ request }) => {
    await resetQuota(request);
  });

  test.afterEach(async ({ request }) => {
    await cleanupUser(request, email);
  });

  test("uploads a reference image, toggles target modality, renders 6-axis breakdown, and dispatches via Copy to", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    await signInViaAuthDialog(page, request, email);

    // Dropping/selecting an image auto-switches to Image mode and reveals Target modality
    await page.getByLabel("Upload reference media").setInputFiles(FIXTURE_IMAGE_PATH);
    await expect(page.getByAltText("sample.png")).toBeVisible();

    const targetTabs = page.getByRole("tablist", { name: "Target modality" });
    await expect(targetTabs).toBeVisible();
    await targetTabs.getByRole("tab", { name: "Image Prompt" }).click();

    const rpcPromise = page.waitForResponse(
      (res) => res.url().includes("/rpc/prompts/reverseEngineer") && res.status() === 200,
    );
    await page.getByRole("button", { name: /Get Prompt from Image/i }).click();
    await rpcPromise;

    await expect(page.getByText(/Style, Lighting & Camera/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Reconstructed Prompt/i)).toBeVisible();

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

    await page.getByRole("menuitem", { name: "Grok" }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __e2eOpened?: string[] }).__e2eOpened?.[0] ?? "",
        ),
      )
      .toMatch(/^https:\/\/grok\.com\//);
    const copiedPrompt = await page.evaluate(
      () => (window as unknown as { __e2eCopied?: string[] }).__e2eCopied?.[0] ?? "",
    );
    expect(copiedPrompt.length).toBeGreaterThan(10);
  });
});

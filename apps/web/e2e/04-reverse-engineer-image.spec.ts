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

  test("uploads a reference image, toggles target modality, renders 6-axis breakdown, and loads Composer", async ({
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

    await page.getByRole("button", { name: /Edit in Prompt Generator/i }).click();
    await expect(page).toHaveURL(/\/compile$/);
  });
});

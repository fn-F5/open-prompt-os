import { cleanupUser, expect, resetQuota, signInViaAuthDialog, test } from "./fixtures.js";

test.describe("07 - Quota Enforcement & PostgreSQL RLS Tenant Isolation @full", () => {
  const emailA = `e2e.rls.a.${Date.now()}@example.com`;
  const emailB = `e2e.rls.b.${Date.now()}@example.com`;

  test.beforeEach(async ({ request }) => {
    await resetQuota(request);
  });

  test.afterEach(async ({ request }) => {
    await cleanupUser(request, emailA);
    await cleanupUser(request, emailB);
  });

  test("enforces 2 shared free guest tries across pages before quota sign-in and isolates private libraries across spaces via RLS", async ({
    browser,
    page,
    request,
  }) => {
    // 1. Guest consumes 2 shared free tries on /compile, then try #3 on / (Video to Prompt) hits QUOTA_EXCEEDED -> AuthDialog
    await page.goto("/compile");
    const rawInput = page.getByRole("textbox").first();
    const compileBtn = page.getByRole("button", { name: "Compile structured prompt" });
    await rawInput.fill("Draft a deployment checklist for a multi-region Postgres rollout");

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const streamOk = page.waitForResponse(
        (res) => res.url().includes("/api/prompts/compose/stream") && res.status() === 200,
      );
      await compileBtn.click();
      await streamOk;
      await expect(page.getByRole("button", { name: /Save to Library/i })).toBeVisible({
        timeout: 10_000,
      });
    }

    await page.goto("/");
    await page.getByLabel("YouTube URL").fill("https://www.youtube.com/watch?v=jNQXAC9IVRw");

    const quotaExceeded = page.waitForResponse(
      (res) =>
        res.url().includes("/api/prompts/reverse-engineer-video/stream") && res.status() === 403,
    );
    await page.getByRole("button", { name: /Get Prompt from Video/i }).click();
    await quotaExceeded;
    await expect(page.getByRole("dialog")).toContainText(
      /Daily Limit Reached|Continue with a Free Workspace/i,
      {
        timeout: 10_000,
      },
    );

    // 2. RLS Tenant Isolation: Space A saves a secret prompt; Space B cannot see it
    await resetQuota(request);
    const secretMarker = `RLS_SECRET_${Date.now()}`;

    const ctxA = await browser.newContext();
    const pageA = await ctxA.newPage();
    await pageA.goto("/compile");
    await signInViaAuthDialog(pageA, request, emailA);
    await pageA.getByRole("textbox").first().fill(`Draft confidential policy for ${secretMarker}`);
    await pageA.getByRole("button", { name: "Compile structured prompt" }).click();
    await expect(pageA.getByRole("button", { name: /Save to Library/i })).toBeVisible({
      timeout: 10_000,
    });
    await pageA.getByRole("button", { name: /Save to Library/i }).click();
    await expect(pageA.getByRole("button", { name: /^Saved to Library$/i })).toBeVisible({
      timeout: 10_000,
    });
    await ctxA.close();

    const ctxB = await browser.newContext();
    const pageB = await ctxB.newPage();
    await pageB.goto("/");
    await signInViaAuthDialog(pageB, request, emailB);
    await pageB.goto("/library");
    await expect(pageB.getByLabel("Search saved prompts")).toBeVisible();
    await expect(pageB.getByText(secretMarker)).toHaveCount(0);

    await pageB.goto("/history");
    await expect(pageB.getByText(secretMarker)).toHaveCount(0);
    await ctxB.close();
  });
});

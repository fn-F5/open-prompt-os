import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { expect, test } from "@playwright/test";

const DIST_DIR = path.resolve(import.meta.dirname, "../dist");

const MIME_MAP: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function startDistServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = (req.url ?? "/").split("?")[0] ?? "/";
      const relPath = cleanPath === "/" ? "sidepanel.html" : cleanPath.replace(/^\/+/, "");
      const filePath = path.join(DIST_DIR, relPath);
      if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME_MAP[ext] ?? "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test.describe("Open Prompt OS Chrome Extension — Full Side Panel E2E", () => {
  let server: http.Server;
  let baseUrl: string;

  test.beforeAll(async () => {
    const started = await startDistServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("verifies built MV3 bundles have zero unsafe-eval or module imports in content scripts", () => {
    for (const file of ["content-youtube.js", "content-ai-tools.js"]) {
      const content = fs.readFileSync(path.join(DIST_DIR, file), "utf8");
      expect(content).not.toContain("new Function");
      expect(content).not.toMatch(/^\s*import\s+/m);
    }
    const bg = fs.readFileSync(path.join(DIST_DIR, "background.js"), "utf8");
    expect(bg).not.toContain("new Function");
  });

  test("exercises all 4 Side Panel tabs end-to-end with zero runtime errors", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    let lastImagePayload: Record<string, unknown> | null = null;

    await page.route("https://openpromptos.com/**", async (route) => {
      const url = route.request().url();

      if (url.endsWith("/api/auth/get-session")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            user: { id: "u_e2e", email: "creator@openpromptos.com", name: "Creator", plan: "pro" },
          }),
        });
        return;
      }

      if (url.endsWith("/rpc/billing/status")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              plan: "pro",
              status: "active",
              remainingDailyPrompts: 8,
              dailyLimit: 50,
              resetAt: new Date().toISOString(),
              seats: 1,
              currentPeriodEnd: null,
            },
          }),
        });
        return;
      }

      if (url.endsWith("/api/prompts/reverse-engineer-video/stream")) {
        const payload = {
          requestId: "req_vid_e2e",
          targetGenerator: "veo",
          providerId: "gemini",
          modelId: "gemini-2.5-flash",
          detectedVariables: [],
          latencyMs: 900,
          remainingDailyRuns: 7,
          overview: {
            durationSeconds: 10,
            aspectRatio: "16:9",
            pacingStyle: "24fps cinematic",
            isSingleTake: false,
            timestampsAreEstimated: true,
          },
          continuityBible: {
            subjectAndWardrobe: "Fluffy pink cat sitting on velvet armchair",
            environmentAndSet: "Warm sunlit studio loft",
            lightingAndColorGrade: "Golden hour rim lighting",
            lensAndOpticalDna: "50mm prime, f/1.8",
            audioAndMusicDna: "Soft purring and gentle acoustic guitar",
            negativeGuardrails: "No flickering fur or distorted eyes",
          },
          shots: [
            {
              shotNumber: 1,
              startTime: "00:00",
              endTime: "00:10",
              transitionIn: "Fade in",
              firstFramePrompt: "Eye-level 50mm frame of a fluffy pink cat on a velvet armchair.",
              motionAndCamera: "Slow dolly push-in as the pink cat blinks",
              audioCue: "Soft purr",
              shotPrompt: "Slow 50mm dolly push-in on a fluffy pink cat bathed in golden light.",
            },
          ],
          masterPrompt:
            "16:9 · 24fps cinematic (~10s). Slow 50mm dolly push-in on a fluffy pink cat bathed in golden hour studio light.",
          suggestedDraft: {
            mode: "video",
            rawInput: "Pink cat shot",
            framework: "costar",
            modelId: "google-video",
            constraints: [],
            guardrails: [],
            advanced: { length: "balanced" },
          },
        };
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: `event: stage\ndata: {"message":"Analyzing frames..."}\n\nevent: done\ndata: ${JSON.stringify(payload)}\n\n`,
        });
        return;
      }

      if (url.endsWith("/rpc/prompts/reverseEngineer")) {
        lastImagePayload = JSON.parse(route.request().postData() ?? "{}") as Record<
          string,
          unknown
        >;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              reconstructedPrompt:
                "Editorial 85mm portrait of a fluffy pink cat under warm sunset rim light.",
              detectedVariables: [],
              breakdown: {
                subject: "Fluffy pink cat",
                styleAndMedium: "Editorial photography",
                lightingAndColor: "Warm sunset rim light",
                cameraAndComposition: "85mm f/1.8",
                moodAndAtmosphere: "Cozy",
                negativePrompt: "No artifacts",
              },
              providerId: "gemini",
              modelId: "gemini-2.5-flash",
              latencyMs: 600,
              requestId: "req_img_e2e",
            },
          }),
        });
        return;
      }

      if (url.endsWith("/api/prompts/compose/stream")) {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'event: text-delta\ndata: {"text":"Structured launch brief "}\n\nevent: done\ndata: {"compiledPrompt":"Structured launch brief for Product Hunt."}\n\n',
        });
        return;
      }

      if (url.endsWith("/rpc/prompts/refine")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              optimizedPrompt: "Repaired copy-ready prompt with explicit guardrails.",
              findings: [
                {
                  id: "f1",
                  category: "missing_context",
                  title: "Missing audience",
                  severity: "warning",
                  evidence: "No target reader specified",
                  recommendation: "Specify target audience and tone.",
                  changedSection: "Context",
                },
              ],
              summary: "Added audience and format constraints.",
              detectedVariables: [],
              unresolvedVariables: [],
              duplicateVariables: [],
              providerId: "gemini",
              modelId: "gemini-2.5-flash",
              latencyMs: 400,
              requestId: "req_fix_e2e",
            },
          }),
        });
        return;
      }

      if (url.endsWith("/rpc/prompts/history")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              items: [
                {
                  id: "saved_1",
                  title: "Cinematic Espresso Reveal",
                  rawInput: "Espresso shot",
                  compiledPrompt: "50mm orbital dolly around a matte black espresso machine.",
                  mode: "video",
                  framework: "costar",
                  modelId: "google-video",
                  category: "Video",
                  tags: ["video"],
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              ],
              nextCursor: null,
            },
          }),
        });
        return;
      }

      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });

    await page.goto(`${baseUrl}/sidepanel.html`);

    // 1. Header loads signed-in session + quota, and production settings hide Local Dev (:3001)
    await expect(page.getByText(/creator@openpromptos\.com · 8 left today/i)).toBeVisible();
    await page.getByTitle("Extension settings").click();
    await expect(page.getByText("Zero-training privacy")).toBeVisible();
    await expect(page.getByText(/Local Dev \(:3001\)/i)).toHaveCount(0);
    await page.getByTitle("Extension settings").click();

    // 2. YouTube Video to Prompt + modification + model-native export tabs
    await page.getByLabel("YouTube URL").fill("https://www.youtube.com/watch?v=jNQXAC9IVRw");
    await page.getByLabel("What do you want to change? (Optional)").fill("make the cat pink");
    await page.getByRole("button", { name: "Get Prompt from Video" }).click();
    await expect(page.getByText(/fluffy pink cat bathed in golden hour/i)).toBeVisible();
    await page.getByRole("button", { name: "Sora" }).click();
    await expect(page.getByText(/Temporal Beat Sheet:/i)).toBeVisible();

    // 3. Image to Prompt + "make the cat pink" modification
    await page.getByRole("button", { name: "Image" }).click();
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.locator('input[type="file"]').setInputFiles({
      name: "cat.png",
      mimeType: "image/png",
      buffer: tinyPng,
    });
    await page.getByLabel("What do you want to change? (Optional)").fill("make the cat pink");
    await page.getByRole("button", { name: "Get Prompt from Image" }).click();
    await expect(page.getByText(/Editorial 85mm portrait of a fluffy pink cat/i)).toBeVisible();
    const sentJson = (lastImagePayload?.json ?? {}) as {
      imageBase64?: string;
      focusNotes?: string;
    };
    expect(sentJson.imageBase64).toBeTruthy();
    expect(sentJson.imageBase64?.startsWith("data:")).toBe(false);
    expect(sentJson.focusNotes).toBe("make the cat pink");

    // 4. Prompt Generator tab
    await page.getByRole("button", { name: "Generator" }).click();
    await page.getByPlaceholder(/Describe your idea/i).fill("Product Hunt launch brief");
    await page.getByRole("button", { name: "Generate Prompt" }).click();
    await expect(page.getByText("Structured launch brief for Product Hunt.")).toBeVisible();

    // 5. Fix Prompt tab
    await page.getByRole("button", { name: "Fix Prompt" }).click();
    await page.getByPlaceholder(/Paste your rough prompt/i).fill("Write a launch post");
    await page.getByRole("button", { name: "Fix My Prompt" }).click();
    await expect(page.getByText("Missing audience:")).toBeVisible();
    await expect(
      page.getByText("Repaired copy-ready prompt with explicit guardrails."),
    ).toBeVisible();

    // 6. Library tab (verifies { items } unwrap without crashing)
    await page.getByRole("button", { name: "Library" }).click();
    await expect(page.getByText("Cinematic Espresso Reveal")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("shows friendly Sign In prompt card instead of raw 401 when signed out", async ({
    page,
  }) => {
    await page.route("https://openpromptos.com/**", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/api/auth/get-session")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ user: null }),
        });
        return;
      }
      await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
    });

    await page.goto(`${baseUrl}/sidepanel.html`);
    await expect(page.getByText(/Guest mode · Zero training/i)).toBeVisible();

    await page.getByRole("button", { name: "Image" }).click();
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.locator('input[type="file"]').setInputFiles({
      name: "cat.png",
      mimeType: "image/png",
      buffer: tinyPng,
    });
    await page.getByRole("button", { name: "Get Prompt from Image" }).click();

    await expect(page.getByText("Sign in to continue")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign In on Open Prompt OS" })).toBeVisible();
    await expect(page.getByText(/Request failed \(401\)/i)).toHaveCount(0);
  });

  test("shows Upgrade to Pro card instead of raw 403 when daily credits are exhausted", async ({
    page,
  }) => {
    await page.route("https://openpromptos.com/**", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/api/auth/get-session")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            user: { id: "u_free", email: "free@openpromptos.com", name: "Free", plan: "free" },
          }),
        });
        return;
      }
      if (url.endsWith("/rpc/billing/status")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              plan: "free",
              status: "active",
              remainingDailyPrompts: 0,
              dailyLimit: 10,
              resetAt: new Date().toISOString(),
              seats: 1,
              currentPeriodEnd: null,
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          json: { code: "FORBIDDEN", data: { code: "QUOTA_EXCEEDED" } },
        }),
      });
    });

    await page.goto(`${baseUrl}/sidepanel.html`);
    await expect(page.getByText(/free@openpromptos\.com · 0 left today/i)).toBeVisible();

    await page.getByRole("button", { name: "Image" }).click();
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.locator('input[type="file"]').setInputFiles({
      name: "cat.png",
      mimeType: "image/png",
      buffer: tinyPng,
    });
    await page.getByRole("button", { name: "Get Prompt from Image" }).click();

    await expect(page.getByText("Daily Free Limit Reached")).toBeVisible();
    await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toBeVisible();
    await expect(page.getByText(/Request failed \(403\)/i)).toHaveCount(0);
  });

  test("allows a signed-out guest to run Image to Prompt for free without upfront sign-in", async ({
    page,
  }) => {
    await page.route("https://openpromptos.com/**", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/api/auth/get-session")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ user: null }),
        });
        return;
      }
      if (url.endsWith("/rpc/prompts/reverseEngineer")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            json: {
              reconstructedPrompt: "Guest free try prompt: sunlit golden retriever portrait.",
              detectedVariables: [],
              breakdown: {
                subject: "Golden retriever",
                styleAndMedium: "Natural light photography",
                lightingAndColor: "Warm sunlight",
                cameraAndComposition: "50mm f/2",
                moodAndAtmosphere: "Joyful",
                negativePrompt: "No blur",
              },
              providerId: "gemini",
              modelId: "gemini-2.5-flash",
              latencyMs: 420,
              requestId: "req_guest_try_1",
            },
          }),
        });
        return;
      }
      await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
    });

    await page.goto(`${baseUrl}/sidepanel.html`);
    await expect(page.getByText(/Guest mode · Zero training/i)).toBeVisible();

    await page.getByRole("button", { name: "Image" }).click();
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.locator('input[type="file"]').setInputFiles({
      name: "dog.png",
      mimeType: "image/png",
      buffer: tinyPng,
    });
    await page.getByRole("button", { name: "Get Prompt from Image" }).click();

    await expect(
      page.getByText(/Guest free try prompt: sunlit golden retriever portrait/i),
    ).toBeVisible();
  });
});

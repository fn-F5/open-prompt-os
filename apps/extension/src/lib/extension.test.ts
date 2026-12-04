import * as fs from "node:fs";
import * as path from "node:path";
import {
  ComposePromptInputSchema,
  RefinePromptInputSchema,
  ReverseEngineerInputSchema,
  type VideoReverseEngineerOutput,
} from "@open-prompt-os/contracts";
import { describe, expect, it } from "vitest";
import { parseSseChunk, stripDataUrlPrefix } from "./api.js";
import { applySubjectRemix, formatVideoPromptForDialect } from "./video-format.js";
import { computeTrimWindow, parseYouTubeUrl } from "./youtube.js";

describe("Chrome Extension core utilities", () => {
  it("parses standard YouTube watch, Shorts, embed, and youtu.be URLs", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=jNQXAC9IVRw&t=12s")).toEqual({
      videoId: "jNQXAC9IVRw",
      canonicalUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      isShorts: false,
    });
    expect(parseYouTubeUrl("https://www.youtube.com/shorts/jNQXAC9IVRw")).toEqual({
      videoId: "jNQXAC9IVRw",
      canonicalUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      isShorts: true,
    });
    expect(parseYouTubeUrl("https://youtu.be/jNQXAC9IVRw")).toEqual({
      videoId: "jNQXAC9IVRw",
      canonicalUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      isShorts: false,
    });
    expect(parseYouTubeUrl("https://example.com/not-youtube")).toBeNull();
  });

  it("enforces the 30-second max clip window in computeTrimWindow", () => {
    expect(computeTrimWindow(12.7, 120)).toEqual({ startOffsetSec: 12, endOffsetSec: 42 });
    expect(computeTrimWindow(50, 62)).toEqual({ startOffsetSec: 50, endOffsetSec: 62 });
    expect(computeTrimWindow(-5, 10)).toEqual({ startOffsetSec: 0, endOffsetSec: 10 });
  });

  it("parses multi-event SSE chunks and preserves partial trailing frames", () => {
    const raw =
      'event: stage\ndata: {"message":"Analyzing frames..."}\n\nevent: done\ndata: {"ok":true}\n\nevent: stage\ndata: {"partial":';
    const { events, rest } = parseSseChunk(raw);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ event: "stage", data: '{"message":"Analyzing frames..."}' });
    expect(events[1]).toEqual({ event: "done", data: '{"ok":true}' });
    expect(rest).toBe('event: stage\ndata: {"partial":');
  });

  it("formats model-native prompts and applies subject remix cleanly", () => {
    const sample: VideoReverseEngineerOutput = {
      requestId: "req_1",
      targetGenerator: "veo",
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      detectedVariables: [],
      latencyMs: 900,
      remainingDailyRuns: 5,
      overview: {
        durationSeconds: 8,
        aspectRatio: "16:9",
        pacingStyle: "24fps cinematic",
        isSingleTake: false,
        timestampsAreEstimated: true,
      },
      continuityBible: {
        subjectAndWardrobe: "Matte black espresso machine",
        environmentAndSet: "Warm wooden cafe bar",
        lightingAndColorGrade: "Golden hour rim light",
        lensAndOpticalDna: "50mm prime, f/1.8",
        audioAndMusicDna: "Espresso steam hiss",
        negativeGuardrails: "No flickering reflections",
      },
      shots: [
        {
          shotNumber: 1,
          startTime: "00:00",
          endTime: "00:08",
          transitionIn: "Fade in",
          firstFramePrompt: "Close-up of espresso portafilter.",
          motionAndCamera: "Slow orbital push-in",
          audioCue: "Hiss of steam",
          shotPrompt: "Slow orbital push-in around matte black espresso machine.",
        },
      ],
      masterPrompt: "Original master prompt.",
      suggestedDraft: {
        mode: "video",
        rawInput: "Original master prompt.",
        framework: "costar",
        modelId: "google-video",
        constraints: [],
        guardrails: [],
        advanced: { length: "balanced" },
      },
    };

    expect(formatVideoPromptForDialect(sample, "original")).toBe("Original master prompt.");
    expect(formatVideoPromptForDialect(sample, "veo")).toContain("Camera & Optics:");
    expect(formatVideoPromptForDialect(sample, "sora")).toContain("Temporal Beat Sheet:");
    expect(formatVideoPromptForDialect(sample, "runway")).toContain("Camera Direction:");
    expect(formatVideoPromptForDialect(sample, "kling_wan")).toContain("Motion Trajectory:");

    const remixed = applySubjectRemix("Original master prompt.", "silver sports car");
    expect(remixed).toContain("silver sports car");
    expect(remixed).toContain("Original master prompt.");
  });

  it("ships a valid Manifest V3 configuration with icons, production host permissions, and sidePanel", () => {
    const manifestPath = path.resolve(import.meta.dirname, "../../public/manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      manifest_version: number;
      description: string;
      permissions: string[];
      host_permissions: string[];
      icons: Record<string, string>;
      side_panel: { default_path: string };
      background: { service_worker: string };
      content_scripts: Array<{ js: string[] }>;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.description.length).toBeLessThanOrEqual(132);
    expect(manifest.permissions).toContain("sidePanel");
    expect(manifest.permissions).toContain("contextMenus");
    expect(manifest.host_permissions).toEqual(["https://openpromptos.com/*"]);
    expect(manifest.side_panel.default_path).toBe("sidepanel.html");
    expect(manifest.background.service_worker).toBe("background.js");
    expect(manifest.content_scripts.flatMap((c) => c.js)).toEqual([
      "content-youtube.js",
      "content-ai-tools.js",
    ]);

    for (const size of ["16", "32", "48", "128"]) {
      const rel = manifest.icons[size];
      expect(rel).toBeTruthy();
      const iconPath = path.resolve(import.meta.dirname, "../../public", rel ?? "");
      expect(fs.existsSync(iconPath)).toBe(true);
    }
  });

  it("matches server Zod input contracts for image, compose, and refine payloads", () => {
    const rawB64 = "A".repeat(64);
    expect(stripDataUrlPrefix(`data:image/jpeg;base64,${rawB64}`)).toBe(rawB64);

    expect(
      ReverseEngineerInputSchema.safeParse({
        imageBase64: stripDataUrlPrefix(`data:image/jpeg;base64,${rawB64}`),
        mimeType: "image/jpeg",
        targetMode: "image",
      }).success,
    ).toBe(true);

    expect(
      ComposePromptInputSchema.safeParse({
        interactionId: "ext_test_1",
        draft: {
          rawInput: "Write a clean migration checklist for Postgres 17",
          mode: "text",
          framework: "costar",
          modelId: "gpt-4.1",
          constraints: [],
          guardrails: [],
          advanced: { length: "balanced" },
        },
      }).success,
    ).toBe(true);

    expect(
      RefinePromptInputSchema.safeParse({
        originalPrompt: "Write a blog post about AI",
        mode: "improve",
        targetLength: "balanced",
      }).success,
    ).toBe(true);
  });
});

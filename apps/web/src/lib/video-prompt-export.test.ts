import type { VideoReverseEngineerOutput } from "@open-prompt-os/contracts";
import { describe, expect, it } from "vitest";
import { formatVideoPromptForDialect } from "./video-prompt-export.js";

const SAMPLE_OUTPUT: VideoReverseEngineerOutput = {
  requestId: "req_vid_1",
  targetGenerator: "veo",
  providerId: "gemini",
  modelId: "gemini-2.5-flash",
  detectedVariables: [],
  latencyMs: 1200,
  remainingDailyRuns: 9,
  overview: {
    durationSeconds: 6,
    aspectRatio: "16:9",
    pacingStyle: "Slow 24fps orbital product reveal",
    isSingleTake: false,
    timestampsAreEstimated: true,
  },
  continuityBible: {
    subjectAndWardrobe: "Brushed titanium espresso machine on honed black slate",
    environmentAndSet: "Minimalist studio countertop with soft mist",
    lightingAndColorGrade: "Warm tungsten rim light with cool slate fill",
    lensAndOpticalDna: "50mm anamorphic prime, f/2.0, subtle 180-degree shutter blur",
    audioAndMusicDna: "Low espresso steam hiss and warm ambient cello swell",
    negativeGuardrails: "No morphing metal textures, no flickering reflections, no watermark",
  },
  shots: [
    {
      shotNumber: 1,
      startTime: "00:00",
      endTime: "00:03",
      transitionIn: "Fade from black",
      motionAndCamera: "Slow orbital dolly-in from left to front center",
      audioCue: "Soft steam hiss rising",
      firstFramePrompt: "Studio close-up of a brushed titanium espresso machine on black slate.",
      shotPrompt:
        "Camera glides smoothly around the brushed titanium espresso machine as steam rises.",
    },
    {
      shotNumber: 2,
      startTime: "00:03",
      endTime: "00:06",
      transitionIn: "Whip-pan cut",
      motionAndCamera: "Tight macro push onto espresso crema pouring into ceramic cup",
      audioCue: "Rich liquid pour over ambient drone",
      firstFramePrompt: "Macro shot of golden espresso crema pouring into a matte black cup.",
      shotPrompt:
        "Tight macro lens pushes toward rich espresso pouring in slow motion under warm rim light.",
    },
  ],
  masterPrompt: "Original master prompt text for Veo.",
  suggestedDraft: {
    mode: "video",
    rawInput: "Original master prompt text for Veo.",
    framework: "costar",
    modelId: "google-video",
    constraints: [],
    guardrails: [],
    advanced: { length: "balanced" },
  },
};

describe("formatVideoPromptForDialect", () => {
  it("returns the exact original masterPrompt for the original dialect", () => {
    expect(formatVideoPromptForDialect(SAMPLE_OUTPUT, "original")).toBe(SAMPLE_OUTPUT.masterPrompt);
  });

  it("formats model-native copy-ready prompts for Veo, Sora, Runway, and Kling/Wan", () => {
    const veo = formatVideoPromptForDialect(SAMPLE_OUTPUT, "veo");
    expect(veo).toContain("Camera & Optics:");
    expect(veo).toContain("Sound & Foley:");
    expect(veo).toContain("Avoid:");

    const sora = formatVideoPromptForDialect(SAMPLE_OUTPUT, "sora");
    expect(sora).toContain("Temporal Beat Sheet:");
    expect(sora).toContain("[00:00 - 00:03]");
    expect(sora).toContain("World & Subject Continuity:");

    const runway = formatVideoPromptForDialect(SAMPLE_OUTPUT, "runway");
    expect(runway).toContain("Camera Direction:");
    expect(runway).toContain("Visual Lock:");
    expect(runway).toContain("Exclude:");

    const kling = formatVideoPromptForDialect(SAMPLE_OUTPUT, "kling_wan");
    expect(kling).toContain("Motion Trajectory:");
    expect(kling).toContain("Negative Prompt:");
  });
});

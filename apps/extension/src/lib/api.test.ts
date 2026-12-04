import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ExtensionApiError,
  listLibraryPrompts,
  runFixPrompt,
  runImageToPrompt,
  streamGeneratePrompt,
  streamVideoToPrompt,
} from "./api.js";

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("Extension API client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("unwraps { items } from /rpc/prompts/history in listLibraryPrompts", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          json: {
            items: [
              {
                id: "p_1",
                title: "Neon Tokyo Shot",
                compiledPrompt: "24fps neon street shot",
                mode: "video",
              },
            ],
            nextCursor: null,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const items = await listLibraryPrompts("neon");
    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("Neon Tokyo Shot");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://openpromptos.com/rpc/prompts/history",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
  });

  it("sends raw imageBase64 and focusNotes in runImageToPrompt", async () => {
    const rawB64 = "A".repeat(64);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          json: {
            reconstructedPrompt: "A pink cat in golden hour studio lighting.",
            detectedVariables: [],
            breakdown: {
              subject: "Pink cat",
              styleAndMedium: "Editorial photo",
              lightingAndColor: "Warm rim light",
              cameraAndComposition: "85mm f/1.8",
              moodAndAtmosphere: "Cozy",
              negativePrompt: "No artifacts",
            },
            providerId: "gemini",
            modelId: "gemini-2.5-flash",
            latencyMs: 500,
            requestId: "req_img_1",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const out = await runImageToPrompt({
      imageDataUrl: `data:image/jpeg;base64,${rawB64}`,
      mimeType: "image/jpeg",
      targetMode: "image",
      focusNotes: "make the cat pink",
    });

    expect(out.reconstructedPrompt).toContain("pink cat");
    const callBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      json: { imageBase64: string; focusNotes: string };
    };
    expect(callBody.json.imageBase64).toBe(rawB64);
    expect(callBody.json.focusNotes).toBe("make the cat pink");
  });

  it("returns a friendly PAYLOAD_TOO_LARGE error on HTTP 413", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Payload Too Large", { status: 413 }),
    );

    await expect(
      runImageToPrompt({
        imageDataUrl: `data:image/png;base64,${"B".repeat(64)}`,
        mimeType: "image/png",
        targetMode: "image",
      }),
    ).rejects.toMatchObject({
      name: "ExtensionApiError",
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("streams stage updates and final payload in streamVideoToPrompt", async () => {
    const stages: string[] = [];
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      makeSseResponse([
        'event: stage\ndata: {"message":"Preparing video clip..."}\n\n',
        'event: stage\ndata: {"message":"Analyzing frames..."}\n\n',
        `event: done\ndata: ${JSON.stringify({
          requestId: "req_vid_1",
          targetGenerator: "veo",
          providerId: "gemini",
          modelId: "gemini-2.5-flash",
          detectedVariables: [],
          latencyMs: 1100,
          remainingDailyRuns: 7,
          overview: {
            durationSeconds: 10,
            aspectRatio: "16:9",
            pacingStyle: "24fps cinematic",
            isSingleTake: true,
            timestampsAreEstimated: true,
          },
          continuityBible: {
            subjectAndWardrobe: "Pink cat on sofa",
            environmentAndSet: "Sunlit living room",
            lightingAndColorGrade: "Warm sunset key light",
            lensAndOpticalDna: "50mm f/2",
            audioAndMusicDna: "Soft purring",
            negativeGuardrails: "No flicker",
          },
          shots: [],
          masterPrompt: "16:9 cinematic shot of a pink cat lounging in sunset light.",
        })}\n\n`,
      ]),
    );

    const out = await streamVideoToPrompt(
      {
        youtubeUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
        startOffsetSec: 0,
        endOffsetSec: 15,
        targetGenerator: "veo",
        focusNotes: "make the cat pink",
      },
      { onStage: (msg) => stages.push(msg) },
    );

    expect(stages).toEqual(["Preparing video clip...", "Analyzing frames..."]);
    expect(out.masterPrompt).toContain("pink cat");
  });

  it("accumulates text-delta chunks and wraps draft in streamGeneratePrompt", async () => {
    const chunks: string[] = [];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        makeSseResponse([
          'event: text-delta\ndata: {"text":"Hello "}\n\n',
          'event: text-delta\ndata: {"text":"world!"}\n\n',
          'event: done\ndata: {"compiledPrompt":"Hello world!"}\n\n',
        ]),
      );

    const res = await streamGeneratePrompt(
      {
        rawInput: "Write a clean onboarding checklist",
        mode: "text",
        framework: "costar",
        modelId: "gpt-4.1",
      },
      { onChunk: (t) => chunks.push(t) },
    );

    expect(res.compiledPrompt).toBe("Hello world!");
    expect(chunks).toEqual(["Hello ", "Hello world!"]);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      interactionId: string;
      draft: { rawInput: string };
    };
    expect(sent.interactionId).toBeTruthy();
    expect(sent.draft.rawInput).toBe("Write a clean onboarding checklist");
  });

  it("selects improve vs autopsy mode in runFixPrompt and surfaces QUOTA_EXCEEDED", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          json: {
            optimizedPrompt: "Improved prompt text",
            findings: [],
            summary: "Clarified goal",
            detectedVariables: [],
            unresolvedVariables: [],
            duplicateVariables: [],
            providerId: "gemini",
            modelId: "gemini-2.5-flash",
            latencyMs: 300,
            requestId: "req_fix_1",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const out = await runFixPrompt({
      originalPrompt: "Write code",
      failedOutput: "Hallucinated API",
    });
    expect(out.optimizedPrompt).toBe("Improved prompt text");
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      json: { mode: string; failedOutput?: string };
    };
    expect(sent.json.mode).toBe("autopsy");
    expect(sent.json.failedOutput).toBe("Hallucinated API");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          message: "Daily quota reached",
          data: { code: "QUOTA_EXCEEDED" },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(runFixPrompt({ originalPrompt: "Write code" })).rejects.toBeInstanceOf(
      ExtensionApiError,
    );
  });
});

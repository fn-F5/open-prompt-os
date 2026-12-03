import type { VideoGeneratorTarget, VideoReverseEngineerOutput } from "@open-prompt-os/contracts";

export type VideoExportDialect = "original" | Exclude<VideoGeneratorTarget, "general">;

export const VIDEO_EXPORT_DIALECT_OPTIONS: ReadonlyArray<{
  readonly value: VideoExportDialect;
  readonly label: string;
}> = [
  { value: "original", label: "Master" },
  { value: "veo", label: "Veo" },
  { value: "sora", label: "Sora" },
  { value: "runway", label: "Runway" },
  { value: "kling_wan", label: "Kling / Wan" },
];

/**
 * Formats a completed VideoReverseEngineerOutput into a copy-ready, zero-placeholder prompt
 * tailored to a specific video generator's syntax without spending additional AI credits.
 */
export function formatVideoPromptForDialect(
  output: VideoReverseEngineerOutput,
  dialect: VideoExportDialect,
): string {
  if (dialect === "original") {
    return output.masterPrompt;
  }

  const { continuityBible: bible, overview, shots } = output;
  const shotTimeline = shots
    .map(
      (s) =>
        `${s.startTime}–${s.endTime} (Shot ${s.shotNumber}, ${s.transitionIn}): ${s.motionAndCamera}. ${s.shotPrompt}${s.audioCue ? ` Audio: ${s.audioCue}.` : ""}`,
    )
    .join("\n");

  switch (dialect) {
    case "veo": {
      const audioLines = shots
        .filter((s) => Boolean(s.audioCue))
        .map((s) => `Shot ${s.shotNumber} (${s.startTime}–${s.endTime}): ${s.audioCue}`)
        .join(" ");

      return [
        `${overview.aspectRatio} cinematic sequence (${overview.pacingStyle}). ${bible.subjectAndWardrobe} inside ${bible.environmentAndSet}.`,
        `Camera & Optics: ${bible.lensAndOpticalDna}.`,
        `Lighting & Color: ${bible.lightingAndColorGrade}.`,
        `Shot Progression:\n${shotTimeline}`,
        `Sound & Foley: ${bible.audioAndMusicDna}${audioLines ? ` ${audioLines}` : ""}`,
        `Avoid: ${bible.negativeGuardrails}`,
      ].join("\n\n");
    }

    case "sora": {
      const beats = shots
        .map(
          (s) =>
            `[${s.startTime} - ${s.endTime}] ${s.transitionIn} — ${s.motionAndCamera}. ${s.shotPrompt}`,
        )
        .join("\n");

      return [
        `Format: ${overview.aspectRatio}, ${overview.pacingStyle}.`,
        `World & Subject Continuity: ${bible.subjectAndWardrobe}. Setting: ${bible.environmentAndSet}.`,
        `Optical & Physical Rendering: ${bible.lensAndOpticalDna}. ${bible.lightingAndColorGrade}. Maintain rigid object geometry and temporally coherent motion across cuts.`,
        `Temporal Beat Sheet:\n${beats}`,
        `Audio Atmosphere: ${bible.audioAndMusicDna}`,
        `Constraints: ${bible.negativeGuardrails}`,
      ].join("\n\n");
    }

    case "runway": {
      const cameraMoves = shots
        .map((s) => `Shot ${s.shotNumber}: ${s.motionAndCamera} (${s.transitionIn})`)
        .join("; ");
      const primaryShot = shots[0]?.shotPrompt ?? output.masterPrompt;

      return [
        `Camera Direction: ${cameraMoves}.`,
        `Scene & Action: ${primaryShot}`,
        `Visual Lock: ${bible.subjectAndWardrobe}; ${bible.environmentAndSet}; ${bible.lightingAndColorGrade}; ${bible.lensAndOpticalDna}.`,
        `Aspect Ratio: ${overview.aspectRatio}.`,
        `Exclude: ${bible.negativeGuardrails}`,
      ].join("\n\n");
    }

    case "kling_wan": {
      const motionSummary = shots
        .map((s) => `(${s.startTime}–${s.endTime}) ${s.motionAndCamera}: ${s.shotPrompt}`)
        .join("\n");

      return [
        `Subject & Style: ${bible.subjectAndWardrobe}. Environment: ${bible.environmentAndSet}.`,
        `Cinematography: ${bible.lensAndOpticalDna}, ${bible.lightingAndColorGrade}, ${overview.pacingStyle}, ${overview.aspectRatio}.`,
        `Motion Trajectory:\n${motionSummary}`,
        `Negative Prompt: ${bible.negativeGuardrails}`,
      ].join("\n\n");
    }
  }
}

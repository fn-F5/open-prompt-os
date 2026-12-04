import type { VideoGeneratorTarget, VideoReverseEngineerOutput } from "@open-prompt-os/contracts";

export type VideoExportDialect = "original" | Exclude<VideoGeneratorTarget, "general">;

export const VIDEO_EXPORT_DIALECTS: ReadonlyArray<{
  readonly value: VideoExportDialect;
  readonly label: string;
}> = [
  { value: "original", label: "Master" },
  { value: "veo", label: "Veo" },
  { value: "sora", label: "Sora" },
  { value: "runway", label: "Runway" },
  { value: "kling_wan", label: "Kling / Wan" },
];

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
    case "veo":
      return [
        `${overview.aspectRatio} cinematic sequence (${overview.pacingStyle}). ${bible.subjectAndWardrobe} inside ${bible.environmentAndSet}.`,
        `Camera & Optics: ${bible.lensAndOpticalDna}.`,
        `Lighting & Color: ${bible.lightingAndColorGrade}.`,
        `Shot Progression:\n${shotTimeline}`,
        `Sound & Foley: ${bible.audioAndMusicDna}`,
        `Avoid: ${bible.negativeGuardrails}`,
      ].join("\n\n");

    case "sora":
      return [
        `Format: ${overview.aspectRatio}, ${overview.pacingStyle}.`,
        `World & Subject Continuity: ${bible.subjectAndWardrobe}. Setting: ${bible.environmentAndSet}.`,
        `Optical & Physical Rendering: ${bible.lensAndOpticalDna}. ${bible.lightingAndColorGrade}.`,
        `Temporal Beat Sheet:\n${shots.map((s) => `[${s.startTime} - ${s.endTime}] ${s.transitionIn} — ${s.motionAndCamera}. ${s.shotPrompt}`).join("\n")}`,
        `Audio Atmosphere: ${bible.audioAndMusicDna}`,
        `Constraints: ${bible.negativeGuardrails}`,
      ].join("\n\n");

    case "runway":
      return [
        `Camera Direction: ${shots.map((s) => `Shot ${s.shotNumber}: ${s.motionAndCamera} (${s.transitionIn})`).join("; ")}.`,
        `Scene & Action: ${shots[0]?.shotPrompt ?? output.masterPrompt}`,
        `Visual Lock: ${bible.subjectAndWardrobe}; ${bible.environmentAndSet}; ${bible.lightingAndColorGrade}; ${bible.lensAndOpticalDna}.`,
        `Aspect Ratio: ${overview.aspectRatio}.`,
        `Exclude: ${bible.negativeGuardrails}`,
      ].join("\n\n");

    case "kling_wan":
      return [
        `Subject & Style: ${bible.subjectAndWardrobe}. Environment: ${bible.environmentAndSet}.`,
        `Cinematography: ${bible.lensAndOpticalDna}, ${bible.lightingAndColorGrade}, ${overview.pacingStyle}, ${overview.aspectRatio}.`,
        `Motion Trajectory:\n${shots.map((s) => `(${s.startTime}–${s.endTime}) ${s.motionAndCamera}: ${s.shotPrompt}`).join("\n")}`,
        `Negative Prompt: ${bible.negativeGuardrails}`,
      ].join("\n\n");
  }
}

export function applySubjectRemix(promptText: string, replacementSubject: string): string {
  const clean = replacementSubject.trim();
  if (!clean) return promptText;
  return `Subject Override: Replace the primary subject with ${clean} while preserving exact camera choreography, lens optics, lighting, color grade, and audio pacing.\n\n${promptText}`;
}

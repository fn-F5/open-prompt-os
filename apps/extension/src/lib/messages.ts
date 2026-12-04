export type SidePanelTab = "media" | "generate" | "fix" | "library";

export type PendingHandoff =
  | {
      readonly kind: "youtube";
      readonly youtubeUrl: string;
      readonly startOffsetSec: number;
      readonly endOffsetSec: number;
      readonly title?: string;
      readonly autoRun?: boolean;
      readonly createdAt: number;
    }
  | {
      readonly kind: "image";
      readonly imageDataUrl: string;
      readonly mimeType: "image/png" | "image/jpeg" | "image/webp";
      readonly sourceUrl?: string;
      readonly autoRun?: boolean;
      readonly createdAt: number;
    }
  | {
      readonly kind: "fix";
      readonly promptText: string;
      readonly sourceHost?: string;
      readonly createdAt: number;
    };

export type ExtensionMessage =
  | {
      readonly type: "OPEN_YOUTUBE_PROMPT";
      readonly payload: {
        readonly youtubeUrl: string;
        readonly startOffsetSec: number;
        readonly endOffsetSec: number;
        readonly title?: string;
        readonly autoRun?: boolean;
      };
    }
  | {
      readonly type: "OPEN_FIX_PROMPT";
      readonly payload: {
        readonly promptText: string;
        readonly sourceHost?: string;
      };
    }
  | {
      readonly type: "OPEN_SIDE_PANEL";
    }
  | {
      readonly type: "INSERT_INTO_ACTIVE_TAB";
      readonly payload: {
        readonly text: string;
        readonly mode?: "replace" | "append";
      };
    }
  | {
      readonly type: "CAPTURE_ACTIVE_INPUT";
    }
  | {
      readonly type: "GET_YOUTUBE_STATE";
    }
  | {
      readonly type: "PENDING_HANDOFF_UPDATED";
      readonly payload: PendingHandoff;
    };

export const PENDING_HANDOFF_STORAGE_KEY = "opos_pending_handoff";
export const API_BASE_URL_STORAGE_KEY = "opos_api_base_url";
export const DEFAULT_API_BASE_URL = "https://openpromptos.com";

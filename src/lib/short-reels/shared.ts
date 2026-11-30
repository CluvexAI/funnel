// Short Video Reels: the shared types, limits and input cleaning. Pure: no storage, no network, no React.
// Product idea: a long video goes in, captioned goal-matched vertical clips come out (download, or schedule through Social Media).

export const LENGTHS = [30, 45, 60] as const;
export const COUNTS = [2, 4, 6, 8] as const;
export const PLATFORM_KEYS = ["ig", "yt"] as const;
export type ReelPlatform = (typeof PLATFORM_KEYS)[number];
export const PLATFORM_LABEL: Record<ReelPlatform, string> = { ig: "Instagram Reels", yt: "YouTube Shorts" };

export const LIMITS = { name: 120, goal: 600, audience: 400, transcriptChars: 600_000, maxVideoSeconds: 4 * 3600, minVideoSeconds: 60, recentProjects: 30 } as const;
/**
 * The most one video file may be. The app puts NO limit on how many videos the Media library holds or how much disk they use: only the disk of this server does (the studio shows how much is free).
 * One file is held to a safety ceiling of 100 GB, which an admin can change with REELS_MAX_VIDEO_GB.
 */
export const maxVideoBytes = (env: NodeJS.ProcessEnv = process.env): number => { const gb = Number(env.REELS_MAX_VIDEO_GB); return (Number.isFinite(gb) && gb >= 1 ? gb : 100) * 1024 ** 3; };

/**
 * How much Media one user (a workspace: the agency, or one reseller) may keep: at least 100 GB. An admin can give more with REELS_MEDIA_QUOTA_GB (a smaller number is ignored: 100 GB is the minimum).
 * This is a limit per user, not a reservation: the server's disk has to have the room too (the studio shows both).
 */
export const MEDIA_MIN_QUOTA_BYTES = 100 * 1e9;
export const mediaQuotaBytes = (env: NodeJS.ProcessEnv = process.env): number => { const gb = Number(env.REELS_MEDIA_QUOTA_GB); return Math.max(MEDIA_MIN_QUOTA_BYTES, Number.isFinite(gb) ? gb * 1e9 : 0); };

export const DEFAULTS = { goalMatchMin: 85, maxLoops: 3, chunkSeconds: 600, chunkOverlap: 2 } as const;

// ─── Transcript ─────────────────────────────────────────────────────────────

export interface Word { w: string; start: number; end: number; conf?: number }
export interface Segment { start: number; end: number; text: string; speaker?: string }
export interface Quality { wpm: number; avgConf: number | null; gapRatio: number; ok: boolean; problems: string[] }
export interface Transcript {
  projectId: string;
  language: string;
  duration: number;
  words: Word[];
  segments: Segment[];
  /** "stt": your speech-to-text service. "import": the person pasted or uploaded the text. */
  provider: "stt" | "import";
  /** True when the word times were worked out from the segment times (an imported transcript without word timestamps): captions then only follow the speech roughly. */
  estimated: boolean;
  quality: Quality;
  createdAt: number;
}

// ─── Moments and reels ──────────────────────────────────────────────────────

export interface Scores { hook: number; goal: number; audience: number; standalone: number; payoff: number; share: number }
export type Tam = "low" | "medium" | "high";
export interface Candidate {
  id: string; projectId: string; start: number; end: number; title: string; summary: string; hook: string;
  scores: Scores; virality: number; goalMatch: number; tam: Tam;
  rank: number; selected: boolean;
  /** "model": Claude scored it. "rules": the built-in rules did, because no model was available. */
  engine: "model" | "rules";
}

export interface ReelCopy { topText: string; hookText: string; postTitle: string; postDescription: string; hashtags: string[]; firstComment: string; thumbTitle: string; thumbAt: number }
export type ReelStatus = "queued" | "editing" | "verifying" | "review" | "approved" | "failed" | "scheduled";

export interface Reel {
  id: string; projectId: string; candidateId: string; index: number; title: string;
  start: number; end: number; length: number;
  status: ReelStatus; loopCount: number; goalMatch: number; needsHumanReview: boolean;
  /** Rendered file in the uploads folder (served by /api/uploads/<name>), and the cover images. */
  file: string | null; thumb: string | null; thumbWide: string | null;
  topText: string; copy: ReelCopy; issues: string[]; error: string;
  /** Candidates this slot already used, so Regenerate picks another moment. */
  avoid: string[];
  postId: string | null;
  createdAt: number; updatedAt: number;
}

export interface Loop { id: string; reelId: string; loopNo: number; verify: VerifyReport; passed: boolean; createdAt: number }
export interface VerifyIssue { type: string; at?: number; detail?: string }
export interface VerifyReport { passed: boolean; goalMatch: number; issues: VerifyIssue[]; fixes: string[]; engine: "model" | "rules" }

// ─── Project ────────────────────────────────────────────────────────────────

export const STAGES = ["ingest", "transcribe", "analyze", "edit", "verify", "thumbnail"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { ingest: "Read the video", transcribe: "Transcribe", analyze: "Find the best moments", edit: "Cut and caption", verify: "Verify against your goal", thumbnail: "Thumbnails" };
export type StageState = "pending" | "running" | "done" | "failed";
export type ProjectStatus = "draft" | "running" | "review" | "failed";

/** A video kept in the Media library: uploaded, or downloaded from a link or YouTube. A project uses one; deleting a project never deletes it. */
export interface MediaItem {
  id: string; name: string;
  /** The file in the uploads folder. */
  file: string; sizeBytes: number; durationSec: number; width: number; height: number; hasAudio: boolean;
  source: "upload" | "link" | "youtube";
  /** The address it came from, for a download (shown so you know where a video is from). */
  link: string;
  /**
   * "downloading": the server is fetching it now (it is in Media from the first second, so nothing that was started can go missing). "ready": it can be used. "failed": it did not arrive; `error` says why.
   */
  status: "downloading" | "ready" | "failed";
  error: string;
  /** The download that is making it, while it runs (live progress is read from there). */
  uploadId: string;
  createdAt: number;
}

/** What shape the finished reels have: the canvas in pixels. */
export const OUTPUT_FORMATS = { "9:16": { w: 1080, h: 1920, label: "9:16 Vertical" }, "16:9": { w: 1920, h: 1080, label: "16:9 Landscape" }, "1:1": { w: 1080, h: 1080, label: "1:1 Square" } } as const;
export type OutputFormat = keyof typeof OUTPUT_FORMATS;
export const FORMAT_KEYS = Object.keys(OUTPUT_FORMATS) as OutputFormat[];
export const formatOf = (v: unknown): OutputFormat => (FORMAT_KEYS as readonly unknown[]).includes(v) ? (v as OutputFormat) : "9:16";

/**
 * How the captions look. `text` is the colour of the words, `highlight` the word being said (null: the default colour), `outline` the edge around the letters, `shadow` a soft shadow, and `stamp` a thick coloured
 * block around the word being said. "none" draws no captions at all. The same data draws the small preview in the studio and the real subtitle file the renderer makes.
 */
export interface CaptionStyle { id: string; label: string; text: string; highlight: string | null; outline: string; outlineW: number; shadow: string | null; stamp: string | null }
export const CAPTION_STYLES: readonly CaptionStyle[] = [
  { id: "none", label: "None", text: "#FFFFFF", highlight: null, outline: "#000000", outlineW: 0, shadow: null, stamp: null },
  { id: "classic", label: "Classic Pop", text: "#FFFFFF", highlight: null, outline: "#000000", outlineW: 7, shadow: null, stamp: null },
  { id: "subtle-gray", label: "Subtle Gray", text: "#D1D5DB", highlight: "#FFFFFF", outline: "#1F2937", outlineW: 3, shadow: "#000000", stamp: null },
  { id: "shadow-mint", label: "Shadow Mint", text: "#FFFFFF", highlight: "#6EE7B7", outline: "#064E3B", outlineW: 5, shadow: "#34D399", stamp: null },
  { id: "subtle-cyan", label: "Subtle Cyan", text: "#FFFFFF", highlight: "#22D3EE", outline: "#0B1220", outlineW: 4, shadow: "#000000", stamp: null },
  { id: "stamp-red", label: "Stamp Red", text: "#FFFFFF", highlight: "#FFFFFF", outline: "#000000", outlineW: 6, shadow: null, stamp: "#DC2626" },
  { id: "retro-gold", label: "Retro Gold", text: "#FFFFFF", highlight: "#FACC15", outline: "#000000", outlineW: 8, shadow: null, stamp: null },
  { id: "sunset", label: "Sunset", text: "#FFF7ED", highlight: "#FB923C", outline: "#431407", outlineW: 6, shadow: null, stamp: null },
  { id: "neon-pink", label: "Neon Pink", text: "#FFFFFF", highlight: "#F472B6", outline: "#500724", outlineW: 6, shadow: "#F472B6", stamp: null },
];
export const captionStyleOf = (id: unknown): CaptionStyle => CAPTION_STYLES.find((s) => s.id === id) ?? CAPTION_STYLES[1];

export interface Project {
  id: string; name: string;
  /** The Media item this project cuts reels from. */
  mediaId: string;
  /** The uploaded source video, a file in the uploads folder. */
  sourceFile: string; sourceName: string; durationSec: number; width: number; height: number; hasAudio: boolean;
  /** The look of the finished reels: the shape, the caption style, and what the person added for the agent. Projects made before these existed read as 9:16, Classic Pop and none (see formatOf, captionStyleOf). */
  format?: OutputFormat; captionStyle?: string; instructions?: string;
  goal: string; audience: string; lengthSec: (typeof LENGTHS)[number]; count: (typeof COUNTS)[number]; platforms: ReelPlatform[];
  status: ProjectStatus; stages: Record<Stage, StageState>; progress: number; message: string; error: string;
  costEstimate: number; costActual: number; goalMatchMin: number; maxLoops: number;
  /** How the transcript was made, for the honest notes in the studio. */
  transcriptEngine: "stt" | "whisper" | "import" | "";
  /** How the moments were chosen. */
  analysisEngine: "model" | "rules" | "";
  createdAt: number; updatedAt: number;
}

export const emptyStages = (): Record<Stage, StageState> => ({ ingest: "pending", transcribe: "pending", analyze: "pending", edit: "pending", verify: "pending", thumbnail: "pending" });

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

export interface ProjectInput { name: string; format: OutputFormat; captionStyle: string; instructions: string; goal: string; audience: string; lengthSec: Project["lengthSec"]; count: Project["count"]; platforms: ReelPlatform[]; goalMatchMin: number; maxLoops: number }
export function cleanProjectInput(raw: unknown): { ok: true; value: ProjectInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const goal = clip(r.goal, LIMITS.goal), audience = clip(r.audience, LIMITS.audience);
  if (goal.length < 5) return { ok: false, error: "Say what the channel is trying to achieve (the AI Agent Goal), in a sentence." };
  if (audience.length < 3) return { ok: false, error: "Say who the videos are for (the Target Audience)." };
  const length = Number(r.lengthSec), count = Number(r.count);
  if (!(LENGTHS as readonly number[]).includes(length)) return { ok: false, error: "Choose a reel length of 30, 45 or 60 seconds." };
  if (!(COUNTS as readonly number[]).includes(count)) return { ok: false, error: "Choose 2, 4, 6 or 8 reels." };
  const platforms = [...new Set((Array.isArray(r.platforms) ? r.platforms : []).filter((p): p is ReelPlatform => (PLATFORM_KEYS as readonly unknown[]).includes(p)))];
  if (!platforms.length) return { ok: false, error: "Choose at least one platform." };
  const gm = Math.round(Number(r.goalMatchMin)), ml = Math.round(Number(r.maxLoops));
  return {
    ok: true,
    value: {
      name: clip(r.name, LIMITS.name), format: formatOf(r.format), captionStyle: captionStyleOf(r.captionStyle).id, instructions: clip(r.instructions, 600), goal, audience, lengthSec: length as Project["lengthSec"], count: count as Project["count"], platforms,
      goalMatchMin: Number.isFinite(gm) && gm >= 50 && gm <= 100 ? gm : DEFAULTS.goalMatchMin,
      maxLoops: Number.isFinite(ml) && ml >= 1 && ml <= 5 ? ml : DEFAULTS.maxLoops,
    },
  };
}

// ─── Cost ───────────────────────────────────────────────────────────────────

/**
 * Estimated Build Credits: the analysis of the whole video, plus each reel's rendering, verifying and thumbnail, for the loops allowed (the worst case). It is an estimate shown before the run;
 * the credits are charged up front and the unused part is not refunded, so the number is the most a run can cost.
 */
export function estimateCredits(input: { durationSec: number; count: number; maxLoops: number }): number {
  const minutes = Math.max(1, Math.ceil(input.durationSec / 60));
  const analysis = Math.ceil(minutes / 10) * 2;
  const perReel = 3 + 2 * input.maxLoops;
  return analysis + input.count * perReel;
}

export const wordCount = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);
export const clockOf = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

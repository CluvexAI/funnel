// AI Meeting: the avatar postures made from the persona's character (see character-sheet.ts). Every picture shows the SAME person, from the same camera
// position and framing, so the live meeting face can switch between them without the person jumping around: a relaxed base, five body postures with a gesture,
// a smile, and one picture with the mouth wide open that gives the animated mouth its real teeth and tongue.
// Pure data and helpers, shared by the server (what to draw), the stage page (what to show) and the tests.

export type PoseKey = "rest" | "palm" | "point" | "chest" | "think" | "lean" | "smile" | "open";

export interface PoseDef {
  key: PoseKey;
  label: string;
  /** What the person is doing in the picture. The face is never described: it comes from the reference photo. */
  does: string;
  /** "base" is the resting picture; "gesture" is shown now and then while the AI speaks; "smile" opens and closes a line; "plate" only lends its mouth. */
  role: "base" | "gesture" | "smile" | "plate";
}

export const POSES: readonly PoseDef[] = [
  { key: "rest", label: "Relaxed", role: "base", does: "sitting upright and relaxed, hands out of sight below the frame, lips gently closed in a calm natural expression, looking straight at the camera" },
  { key: "palm", label: "Open palm", role: "gesture", does: "lips gently closed, one hand raised to chest height with the open palm turned up, as if explaining a point, looking straight at the camera" },
  { key: "point", label: "Emphasis", role: "gesture", does: "lips gently closed, one hand raised with the index finger up to stress a point, looking straight at the camera" },
  { key: "chest", label: "Sincere", role: "gesture", does: "lips gently closed, one hand resting flat on the chest in a sincere gesture, looking straight at the camera" },
  { key: "think", label: "Thinking", role: "gesture", does: "lips gently closed, one hand near the chin in a thoughtful gesture, looking slightly upward then at the camera" },
  { key: "lean", label: "Engaged", role: "gesture", does: "lips gently closed, leaning slightly forward toward the camera with both hands together in front, an engaged and attentive posture" },
  { key: "smile", label: "Smile", role: "smile", does: "a warm broad smile showing the teeth, hands out of sight, looking straight at the camera" },
  { key: "open", label: "Mouth open", role: "plate", does: "talking with the mouth wide open so the upper teeth, lower teeth and tongue are clearly visible, hands out of sight, looking straight at the camera" },
];

export const POSE_KEYS: readonly PoseKey[] = POSES.map((p) => p.key);
export const GESTURE_KEYS: readonly PoseKey[] = POSES.filter((p) => p.role === "gesture").map((p) => p.key);
export const isPoseKey = (v: unknown): v is PoseKey => typeof v === "string" && (POSE_KEYS as readonly string[]).includes(v);

/** The media kind a posture picture is saved under. */
export const poseMedia = (k: PoseKey): `pose-${PoseKey}` => `pose-${k}`;

/** What to draw for one posture. The framing sentence is the same for all, so the head stays where it is from one picture to the next. */
export function posePrompt(def: PoseDef, opts: { role?: string } = {}): string {
  const who = opts.role?.trim() ? ` (${opts.role.trim().slice(0, 60)})` : "";
  return [
    `The exact same person as in the reference photo${who}: ${def.does}.`,
    "Keep the camera, framing, crop, lighting, plain background, clothes, hairstyle and head position exactly as in the first reference photo: a fixed camera on a tripod, head and upper body centred, the face in the same place and the same size in the frame.",
    "Only the posture, hands and expression change. Realistic photograph quality, sharp focus. No text, no labels, no watermark, no extra people.",
  ].join(" ");
}

const hash = (n: number): number => { const s = Math.sin(n * 91.7 + 17.3) * 43758.5453; return s - Math.floor(s); };
export const SLOT_MS = 3200;

/**
 * Which posture to show at `ms` after the AI began speaking. Time is cut into slots; in each slot the body takes one gesture for most of it, then comes
 * back to the base, and the gesture never repeats the one before. The same on every run, so it can be tested. `null` means the base picture.
 */
export function gestureAt(ms: number, keys: readonly PoseKey[], seed = 0): PoseKey | null {
  if (!keys.length || ms < 0) return null;
  const slot = Math.floor(ms / SLOT_MS), inSlot = (ms % SLOT_MS) / SLOT_MS;
  if (slot === 0 && inSlot < 0.3) return null; // a moment of calm before the first gesture
  if (inSlot > 0.72) return null;
  // Even and odd slots draw from different halves of the list, so two gestures in a row are never the same one (and no slot depends on the one before it).
  const half = keys.filter((_, i) => i % 2 === slot % 2);
  const pool = half.length ? half : keys;
  return pool[Math.floor(hash(slot + seed * 13) * pool.length) % pool.length];
}

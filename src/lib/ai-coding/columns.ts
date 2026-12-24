// AI Coding Agent: how wide the Projects and Files columns are. The conversation in the middle takes what is left, so only these
// two are stored. Pure functions: the screen keeps the numbers, this keeps them inside sensible limits.

export interface Columns { projects: number; files: number }
export type Column = keyof Columns;

export const DEFAULT_COLUMNS: Columns = { projects: 230, files: 520 };
export const LIMITS: Record<Column, { min: number; max: number }> = { projects: { min: 160, max: 440 }, files: { min: 300, max: 1000 } };
/** The conversation never gets narrower than this. */
export const CHAT_MIN = 280;
/** What one press of the + or - button, or one arrow key on a divider, moves. */
export const STEP = 40;
/** Below this width of the work area (not of the browser window, the sidebar takes some) the columns stack and the controls are hidden.
 *  It is the three smallest columns plus the two dividers: 160 + 280 + 300 + 2 * 16. */
export const WIDE_ROW = 780;
export const STORAGE_KEY = "ai-coding-columns";

const round = (n: number): number => Math.round(n);

/** Keep both widths inside their limits and leave the conversation at least CHAT_MIN of `total` (the row's width, less its dividers).
 *  `keep` is the column being changed: when space runs out the other one gives way first. */
export function fitColumns(c: Columns, total: number, keep: Column = "files"): Columns {
  const out: Columns = {
    projects: Math.min(LIMITS.projects.max, Math.max(LIMITS.projects.min, round(Number(c.projects) || DEFAULT_COLUMNS.projects))),
    files: Math.min(LIMITS.files.max, Math.max(LIMITS.files.min, round(Number(c.files) || DEFAULT_COLUMNS.files))),
  };
  if (!(total > 0)) return out;
  const other: Column = keep === "files" ? "projects" : "files";
  let over = out.projects + out.files + CHAT_MIN - total;
  if (over > 0) { const give = Math.min(over, out[other] - LIMITS[other].min); out[other] -= give; over -= give; }
  if (over > 0) out[keep] = Math.max(LIMITS[keep].min, out[keep] - over);
  return out;
}

/** Widen (+) or narrow (-) one column by `by` pixels. */
export const resize = (c: Columns, column: Column, by: number, total: number): Columns => fitColumns({ ...c, [column]: c[column] + by }, total, column);

/** Read what was saved; anything odd falls back to the defaults. */
export function parseColumns(raw: string | null): Columns {
  try {
    const v = JSON.parse(raw ?? "") as Partial<Columns> | null;
    if (v && typeof v.projects === "number" && typeof v.files === "number" && Number.isFinite(v.projects) && Number.isFinite(v.files)) return fitColumns({ projects: v.projects, files: v.files }, 0);
  } catch { /* nothing saved, or not JSON */ }
  return { ...DEFAULT_COLUMNS };
}

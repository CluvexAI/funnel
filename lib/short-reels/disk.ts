// Short Video Reels: how much room the disk of the uploads folder has (kept in its own small module so the routes and the upload code share one copy).
import { mkdir, statfs } from "node:fs/promises";
import { uploadDir } from "@/lib/uploads/storage";

export interface DiskInfo { freeBytes: number; totalBytes: number }
export async function diskInfo(): Promise<DiskInfo> {
  await mkdir(uploadDir(), { recursive: true });
  const s = await statfs(uploadDir());
  return { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) };
}

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Проверяем реальный тип по сигнатуре (magic bytes), а не по заявленному MIME. */
const signatures: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/webp", ext: "webp", test: (b) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
  { mime: "application/pdf", ext: "pdf", test: (b) => b.toString("ascii", 0, 5) === "%PDF-" },
  { mime: "application/zip", ext: "zip", test: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
];

export function detectMime(buf: Buffer): { mime: string; ext: string } | null {
  for (const s of signatures) if (buf.length >= 12 && s.test(buf)) return { mime: s.mime, ext: s.ext };
  return null;
}

export function safeName(name: string) {
  return name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 100) || "file";
}

export async function saveUpload(buf: Buffer) {
  if (buf.length > MAX_FILE_BYTES) throw new Error("FILE_TOO_LARGE");
  const t = detectMime(buf);
  if (!t) throw new Error("FILE_TYPE_NOT_ALLOWED");
  const dir = process.env.UPLOAD_DIR || "./uploads";
  await mkdir(dir, { recursive: true });
  const rel = `${randomUUID()}.${t.ext}`;
  await writeFile(path.join(dir, rel), buf, { mode: 0o600 });
  return { path: rel, mime: t.mime };
}

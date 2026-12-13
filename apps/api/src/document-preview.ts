import { BadRequestException, Logger } from "@nestjs/common";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
const execute = promisify(execFile);
const log = new Logger("DocumentPreview");
// Typing and tab changes can request the same document more than once. Share conversion work
// and retain only a small, bounded set of successful PDFs; failed jobs must remain retryable.
const pending = new Map<string, Promise<Buffer>>();
const cache = new Map<string, Buffer>();
const cacheLimit = 32 * 1024 * 1024;
let cacheBytes = 0;
/** LibreOffice on a desktop can take tens of seconds per document; the server image is faster. */
const timeoutMs = () => {
  const value = Number(process.env.LIBREOFFICE_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : 120_000;
};
/** Render the actual bytes in an isolated office profile; never invoke a shell. */
export async function previewPdf(bytes: Buffer, kind: string): Promise<Buffer> {
  if (kind === "PDF") return bytes;
  const key = createHash("sha256")
    .update(process.env.LIBREOFFICE_BIN || "libreoffice")
    .update("\0")
    .update(bytes)
    .digest("hex");
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const existing = pending.get(key);
  if (existing) return existing;
  const job = convertDocx(bytes).then((pdf) => {
    if (pdf.length <= cacheLimit) {
      while (cache.size >= 8 || cacheBytes + pdf.length > cacheLimit) {
        const oldest = cache.keys().next().value!;
        cacheBytes -= cache.get(oldest)!.length;
        cache.delete(oldest);
      }
      cache.set(key, pdf);
      cacheBytes += pdf.length;
    }
    return pdf;
  });
  pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}

async function convertDocx(bytes: Buffer): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), "codecash-preview-"));
  try {
    await writeFile(join(folder, "document.docx"), bytes);
    await execute(
      process.env.LIBREOFFICE_BIN || "libreoffice",
      [
        `-env:UserInstallation=${pathToFileURL(join(folder, "profile")).href}`,
        "--headless",
        "--convert-to",
        "pdf:writer_pdf_Export",
        "--outdir",
        folder,
        join(folder, "document.docx"),
      ],
      { timeout: timeoutMs(), maxBuffer: 1024 * 1024 },
    );
    const path = join(folder, "document.pdf");
    if ((await stat(path)).size > 40 * 1024 * 1024)
      throw new Error("PREVIEW_TOO_LARGE");
    const pdf = await readFile(path);
    if (pdf.subarray(0, 5).toString() !== "%PDF-")
      throw new Error("INVALID_PREVIEW_PDF");
    return pdf;
  } catch (error) {
    // Keep file contents and converter output out of logs, but expose actionable setup errors.
    const detail = error as NodeJS.ErrnoException & { killed?: boolean };
    log.warn(
      `DOCX conversion failed (${detail.code ?? (detail.killed ? "TIMEOUT" : "NO_PDF")}); check LIBREOFFICE_BIN and the local converter.`,
    );
    throw new BadRequestException("DOCUMENT_PREVIEW_UNAVAILABLE");
  } finally {
    // On Windows a timed-out office process can still hold the folder; a leftover
    // temporary folder must not turn the preview error into a 500.
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

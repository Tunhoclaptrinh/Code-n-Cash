import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { previewPdf } from "../../apps/api/dist/document-preview.js";

test("DOCX preview shares work, caches successful PDFs and permits retries after failure", async () => {
  const folder = await mkdtemp(join(tmpdir(), "codecash-converter-test-"));
  const previousBin = process.env.LIBREOFFICE_BIN;
  const bin = join(folder, "converter.cjs");
  const count = join(folder, "calls");
  const mode = join(folder, "mode");
  try {
    await writeFile(
      bin,
      `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
fs.appendFileSync(${JSON.stringify(count)}, "call\\n");
const mode = fs.readFileSync(${JSON.stringify(mode)}, "utf8");
if (mode === "fail") process.exit(1);
const folder = process.argv[process.argv.indexOf("--outdir") + 1];
setTimeout(() => fs.writeFileSync(path.join(folder, "document.pdf"),
  mode === "invalid" ? "not a PDF" : "%PDF-1.7\\npreview"), 50);
`,
      { mode: 0o700 },
    );
    process.env.LIBREOFFICE_BIN = bin;
    await writeFile(mode, "ok");
    const calls = async () =>
      (await readFile(count, "utf8")).trim().split("\n").length;
    const input = Buffer.from("same DOCX input");
    const [first, second] = await Promise.all([
      previewPdf(input, "DOCX"),
      previewPdf(input, "DOCX"),
    ]);
    assert.deepEqual(first, second);
    assert.equal(await calls(), 1, "concurrent viewers share one converter");
    assert.deepEqual(await previewPdf(input, "DOCX"), first);
    assert.equal(await calls(), 1, "reopening a document uses its cached PDF");

    await writeFile(mode, "fail");
    const retryInput = Buffer.from("retry DOCX input");
    await assert.rejects(
      previewPdf(retryInput, "DOCX"),
      /DOCUMENT_PREVIEW_UNAVAILABLE/,
    );
    await writeFile(mode, "ok");
    assert.deepEqual(await previewPdf(retryInput, "DOCX"), first);
    assert.equal(await calls(), 3, "failed conversion does not poison retries");

    await writeFile(mode, "invalid");
    await assert.rejects(
      previewPdf(Buffer.from("bad output"), "DOCX"),
      /DOCUMENT_PREVIEW_UNAVAILABLE/,
    );
    const pdf = Buffer.from("%PDF-1.7\noriginal");
    assert.equal(await previewPdf(pdf, "PDF"), pdf);
    assert.equal(await calls(), 4, "PDF originals bypass the converter");
  } finally {
    if (previousBin === undefined) delete process.env.LIBREOFFICE_BIN;
    else process.env.LIBREOFFICE_BIN = previousBin;
    await rm(folder, { recursive: true, force: true });
  }
});

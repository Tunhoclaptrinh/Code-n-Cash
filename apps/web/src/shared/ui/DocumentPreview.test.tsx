import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { platform } from "../api/platform";
import { DocumentPreview } from "./DocumentPreview";

vi.mock("../api/platform", () => ({ platform: { download: vi.fn() } }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(platform.download).mockReset();
});

it("retries a failed conversion without selecting the file again", async () => {
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:preview"),
    revokeObjectURL: vi.fn(),
  });
  vi.mocked(platform.download)
    .mockRejectedValueOnce(new Error("converter unavailable"))
    .mockResolvedValueOnce(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
  const file = new File(["docx"], "contract.docx");
  const { unmount } = render(<DocumentPreview file={file} name={file.name} />);
  fireEvent.click(await screen.findByRole("button", { name: /Thử lại/ }));
  expect((await screen.findByTitle(file.name)).getAttribute("src")).toBe(
    "blob:preview#view=FitH",
  );
  expect(platform.download).toHaveBeenCalledTimes(2);
  unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
});

it("cancels an obsolete preview request when the selected document changes", async () => {
  const signals: AbortSignal[] = [];
  vi.mocked(platform.download).mockImplementation((_path, init) => {
    signals.push(init!.signal as AbortSignal);
    return new Promise<Blob>(() => {});
  });
  const { rerender, unmount } = render(
    <DocumentPreview documentId="first" name="first.docx" />,
  );
  await waitFor(() => expect(signals).toHaveLength(1));
  rerender(<DocumentPreview documentId="second" name="second.docx" />);
  await waitFor(() => expect(signals).toHaveLength(2));
  expect(signals[0].aborted).toBe(true);
  expect(signals[1].aborted).toBe(false);
  unmount();
  expect(signals[1].aborted).toBe(true);
});

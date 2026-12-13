import { useEffect, useRef, useState } from "react";
import { Alert, Button, Spin } from "antd";
import { DownloadOutlined, ReloadOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { downloadBlob } from "@codecash/ui";
import { platform } from "../api/platform";
/** Authenticated bytes only; revoke object URLs when a document changes or closes. */
export function DocumentPreview({
  previewPath,
  file,
  documentId,
  name,
  onReady,
  keepPrevious = false,
  onLoadingChange,
  showDownload = true,
  onDocumentChange,
}: {
  previewPath?: string;
  file?: File;
  documentId?: string;
  name: string;
  onReady?: (ready: boolean) => void;
  /** Keep showing the last rendered document while a new source loads, instead of a spinner. */
  keepPrevious?: boolean;
  /** True while a source is being fetched or converted; false once it rendered or failed. */
  onLoadingChange?: (loading: boolean) => void;
  /** Off when the parent offers the download itself (for example in its header). */
  showDownload?: boolean;
  /** The rendered PDF, so a parent can offer it for download; undefined when there is none. */
  onDocumentChange?: (pdf?: Blob) => void;
}) {
  const { t } = useTranslation("contracts");
  const [result, setResult] = useState<{
    url: string;
    blob: Blob;
    source: File | string;
  }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const source = file ?? previewPath ?? documentId;
  const keptUrl = useRef<string | undefined>(undefined);
  useEffect(
    () => () => {
      if (keptUrl.current) URL.revokeObjectURL(keptUrl.current);
    },
    [],
  );
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let url: string | undefined;
    setFailed(false);
    onReady?.(false);
    if (!source) {
      onLoadingChange?.(false);
      return;
    }
    onLoadingChange?.(true);
    const load = async () => {
      try {
        let blob: Blob;
        if (
          file?.type === "application/pdf" ||
          file?.name.toLowerCase().endsWith(".pdf")
        )
          blob = new Blob([file], { type: "application/pdf" });
        else if (file) {
          const body = new FormData();
          body.append("file", file);
          blob = await platform.download("/documents/preview", {
            method: "POST",
            body,
            signal: controller.signal,
          });
        } else
          blob = await platform.download(
            previewPath ??
              `/documents/${encodeURIComponent(documentId!)}/preview`,
            { signal: controller.signal },
          );
        if (!active) return;
        url = URL.createObjectURL(blob);
        if (keepPrevious) {
          // The displayed document owns its URL until the next one has rendered.
          const old = keptUrl.current;
          keptUrl.current = url;
          if (old) URL.revokeObjectURL(old);
        }
        setResult({ url, blob, source });
        onLoadingChange?.(false);
      } catch {
        if (active) {
          setFailed(true);
          onLoadingChange?.(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
      if (url && !keepPrevious) URL.revokeObjectURL(url);
    };
  }, [
    source,
    file,
    documentId,
    previewPath,
    onReady,
    keepPrevious,
    onLoadingChange,
    attempt,
  ]);
  const shown =
    !failed &&
    !!source &&
    !!result &&
    (keepPrevious || result.source === source);
  useEffect(() => {
    onDocumentChange?.(shown ? result?.blob : undefined);
  }, [shown, result, onDocumentChange]);
  if (!source)
    return <Alert type="info" title={t("contractUpload.preview.selectFile")} />;
  if (failed)
    return (
      <Alert
        type="warning"
        showIcon
        title={t("contractUpload.preview.unavailable")}
        action={
          <Button
            icon={<ReloadOutlined />}
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t("contractUpload.preview.retry")}
          </Button>
        }
      />
    );
  if (!result || (result.source !== source && !keepPrevious))
    return (
      <Spin tip={t("contractUpload.preview.loading")}>
        <div style={{ height: 160 }} />
      </Spin>
    );
  return (
    // A plain column, not Space: the frame must take the column width, never its own.
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        width: "100%",
        minWidth: 0,
      }}
    >
      {showDownload ? (
        <Button
          icon={<DownloadOutlined />}
          onClick={() =>
            downloadBlob(result.blob, name.replace(/\.[^.]+$/, "") + ".pdf")
          }
        >
          {t("contractUpload.preview.downloadPdf")}
        </Button>
      ) : null}
      <iframe
        title={name}
        // Fit the page to the frame width so the viewer never scrolls sideways.
        src={`${result.url}#view=FitH`}
        style={{
          display: "block",
          width: "100%",
          height: "min(75dvh, 900px)",
          minHeight: 400,
          border: "1px solid var(--border-subtle)",
          borderRadius: 8,
        }}
        data-testid="real-document-preview"
        onLoad={() => onReady?.(true)}
        onError={() => onReady?.(false)}
      />
    </div>
  );
}

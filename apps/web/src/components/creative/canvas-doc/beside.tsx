"use client";

/** The pane beside the text, where an embedded board, diagram or document is worked on in its own editor. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { CreativeArtifactDetail } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { CreativeBoard } from "../board";
import { CreativeDocument } from "../document";
import { CreativeMermaid } from "../mermaid";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** An embedded piece of work, opened beside the text to work on. */
export function Beside({
  token,
  spaceId,
  artifactId,
  close,
}: {
  token: string;
  spaceId: string;
  artifactId: string;
  close: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<CreativeArtifactDetail | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const noop = useCallback(() => {}, []);
  useEffect(() => {
    let live = true;
    void api
      .creative(token)
      .artifact(spaceId, artifactId)
      .then(
        (d) => {
          if (live) setData(d);
        },
        (e) => {
          if (live) setError(errorText(e));
        },
      );
    return () => {
      live = false;
    };
  }, [token, spaceId, artifactId, errorText]);
  const save = async (body: { title?: string; content?: Record<string, unknown> }) => {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      setData(
        await api.creative(token).saveArtifact(spaceId, artifactId, { revision: data.artifact.revision, ...body }),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  let body: ReactNode = null;
  if (data?.artifact.kind === "whiteboard")
    body = (
      <CreativeBoard
        token={token}
        spaceId={spaceId}
        artifactId={artifactId}
        title={data.artifact.title}
        busy={busy}
        onDirty={noop}
        onPending={noop}
        onMeta={noop}
        onSaveTitle={(title) => save({ title })}
      />
    );
  else if (data?.artifact.kind === "mermaid")
    body = (
      <CreativeMermaid key={data.artifact.revision} data={data} busy={busy} onDirty={noop} onSave={(b) => save(b)} />
    );
  else if (data?.artifact.kind === "document")
    body = (
      <CreativeDocument
        token={token}
        spaceId={spaceId}
        artifactId={artifactId}
        title={data.artifact.title}
        busy={busy}
        onDirty={noop}
        onPending={noop}
        onMeta={noop}
        onSaveTitle={(title) => save({ title })}
      />
    );
  return (
    <section
      className="min-w-0 space-y-3 rounded-2xl border border-slate-200 p-3 dark:border-slate-700"
      aria-label={t("creative.canvas.beside")}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">{t("creative.canvas.beside")}</h4>
        <Button variant="ghost" onClick={close}>
          {t("creative.canvas.closeBeside")}
        </Button>
      </div>
      <ErrorText error={error} />
      {body}
    </section>
  );
}

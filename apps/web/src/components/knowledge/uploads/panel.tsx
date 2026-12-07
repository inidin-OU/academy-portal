"use client";

/**
 * The upload of files or a folder into an upload area: the rights question, the queue sent a few files
 * at a time, and what the reader made of each file sent.
 */

import { useEffect, useRef, useState } from "react";
import {
  ANALYSIS_ONLY_DAYS,
  QUARANTINE_DAYS,
  knowledgeUploadOrigins,
  type KnowledgeUploadAreaView,
  type KnowledgeUploadOrigin,
  type KnowledgeUploadView,
} from "@academy/contracts";
import { Button, Card, Field, Select, Textarea } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { api, ApiRequestError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { MoreText } from "@/components/more-text";
import { QueueRow } from "../upload-queue";

const AT_ONCE = 2;
const DONE = new Set(["ready", "review", "excluded", "quarantined", "pending", "skipped", "failed"]);

/** A file in the upload queue: its place, the kind of rights it is sent with, and how far it is. */
export interface Queued {
  key: string;
  file: File;
  path: string;
  origin: KnowledgeUploadOrigin;
  state: "waiting" | "sending" | "sent" | "refused";
  progress: number;
  upload: KnowledgeUploadView | null;
  error: string | null;
  /** Refused as copy-protected (ADR 0534): it can be sent again with the organisation's rights confirmed. */
  copyProtected?: boolean;
}

/** The upload part's title and what happens to the files, the first sentence with "More". */
function UploadIntro({ admin }: { admin: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <h3 className="font-semibold">{t("knowledge.uploads.title")}</h3>
      <MoreText
        text={
          admin ? t("knowledge.uploads.introAdmin") : t("knowledge.uploads.introTrainer", { days: QUARANTINE_DAYS })
        }
        className="max-w-3xl text-sm text-slate-500"
      />
    </>
  );
}

/** A file's place below the chosen folder (or just its name). */
const pathOf = (f: File) =>
  ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/^\/+/, "");

/** Whether the organisation keeps a file of this kind (only an analysis-only file is not kept). */
const keeps = (o: KnowledgeUploadOrigin) => o !== "licensed_analysis";

/**
 * What the waiting files ask for before they can be sent: a licence proof, the rights confirmed. With an
 * empty queue the chosen kind decides, so the fields show before the first file is chosen.
 */
function needsOf(queue: Queued[], origin: KnowledgeUploadOrigin) {
  const needsProof =
    queue.some((q) => q.state === "waiting" && q.origin === "licensed_permanent") ||
    (origin === "licensed_permanent" && !queue.length);
  const needsConfirm = queue.some((q) => q.state === "waiting" && keeps(q.origin)) || (keeps(origin) && !queue.length);
  return { needsProof, needsConfirm };
}

/** Chooses files or a folder, asks for the rights, and sends the queue; `onUploaded` runs after each run. */
export function UploadPanel({
  token,
  areas,
  admin,
  onUploaded,
}: {
  token: string;
  areas: KnowledgeUploadAreaView[];
  admin: boolean;
  onUploaded?: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [areaId, setAreaId] = useState(areas[0]?.id ?? "");
  const [origin, setOrigin] = useState<KnowledgeUploadOrigin>("licensed_analysis");
  const [confirmed, setConfirmed] = useState(false);
  const [proof, setProof] = useState("");
  const [queue, setQueue] = useState<Queued[]>([]);
  const [running, setRunning] = useState(false);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const declaration = t("knowledge.uploads.declaration");
  useEffect(() => {
    if (!areas.some((a) => a.id === areaId)) setAreaId(areas[0]?.id ?? "");
  }, [areas, areaId]);
  useEffect(() => {
    // Some browsers only take a folder with this attribute; React has no prop for it.
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);

  const { needsProof, needsConfirm } = needsOf(queue, origin);

  const add = (list: FileList | null) => {
    if (!list) return;
    const now = Date.now();
    setQueue((q) => [
      ...q,
      ...Array.from(list).map((file, i) => ({
        key: `${now}-${i}-${pathOf(file)}`,
        file,
        path: pathOf(file),
        origin,
        state: "waiting" as const,
        progress: 0,
        upload: null,
        error: null,
      })),
    ]);
  };
  const patch = (key: string, p: Partial<Queued>) =>
    setQueue((q) => q.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const setAll = (o: KnowledgeUploadOrigin) => {
    setOrigin(o);
    setQueue((q) => q.map((x) => (x.state === "waiting" ? { ...x, origin: o } : x)));
  };

  async function send(item: Queued, batch: { files: number; bytes: number }, copyProtected = false) {
    patch(item.key, { state: "sending", error: null, copyProtected: false });
    try {
      const { upload } = await api.knowledge.startUpload(token, {
        areaId,
        path: item.path,
        size: item.file.size,
        origin: item.origin,
        confirmed: keeps(item.origin) && confirmed,
        ...(keeps(item.origin) ? { declaration } : {}),
        ...(item.origin === "licensed_permanent" ? { licenceProof: proof.trim() } : {}),
        batch,
        copyProtected,
      });
      const sent = await api.knowledge.sendUpload(token, upload.id, item.file, (progress) =>
        patch(item.key, { progress }),
      );
      patch(item.key, { state: "sent", progress: 1, upload: sent.upload });
    } catch (err) {
      patch(item.key, {
        state: "refused",
        error: errorText(err),
        copyProtected: err instanceof ApiRequestError && err.code === "copy_protected",
      });
    }
  }

  /** A copy-protected PDF, sent again once the person confirms the organisation's rights to its content. */
  async function sendCopyProtected(item: Queued) {
    const yes = await askConfirm(t("knowledge.documents.copyProtectedQuestion", { title: item.file.name }), {
      confirm: t("knowledge.uploads.copyProtectedConfirm"),
    });
    if (yes) await send(item, { files: 1, bytes: item.file.size }, true);
  }

  async function start() {
    const waiting = queue.filter((q) => q.state === "waiting");
    if (!waiting.length || !areaId) return;
    setRunning(true);
    const batch = { files: waiting.length, bytes: waiting.reduce((n, q) => n + q.file.size, 0) };
    const left = [...waiting];
    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, left.length) }, async () => {
        for (let next = left.shift(); next; next = left.shift()) await send(next, batch);
      }),
    );
    setRunning(false);
    onUploaded?.();
  }

  // What the reader made of the files sent: looked at again until each is read.
  const reading = queue.filter((q) => q.upload && !DONE.has(q.upload.status)).map((q) => q.upload!.id);
  const readingKey = reading.join(",");
  useEffect(() => {
    if (!readingKey) return;
    const timer = setInterval(() => {
      api.knowledge.uploads(token, { ids: readingKey.split(",") }).then(
        ({ uploads }) =>
          setQueue((q) => q.map((x) => ({ ...x, upload: uploads.find((u) => u.id === x.upload?.id) ?? x.upload }))),
        () => {},
      );
    }, 4000);
    return () => clearInterval(timer);
  }, [token, readingKey]);

  const sentCount = queue.filter((q) => q.state === "sent").length;
  const refused = queue.filter(
    (q) => q.state === "refused" || q.upload?.status === "skipped" || q.upload?.status === "failed",
  );
  const ready =
    Boolean(areaId) &&
    queue.some((q) => q.state === "waiting") &&
    (!needsConfirm || confirmed) &&
    (!needsProof || proof.trim().length > 0);

  if (!areas.length)
    return (
      <p className="text-sm text-slate-500">
        {admin ? t("knowledge.uploads.noAreasAdmin") : t("knowledge.uploads.noAreas")}
      </p>
    );

  return (
    <Card data-testid="upload-panel" className="space-y-4">
      <UploadIntro admin={admin} />
      <Field label={t("knowledge.uploads.area")}>
        <Select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={t("knowledge.uploads.rights")}
        hint={t(`knowledge.uploads.originHint.${origin}`, { days: ANALYSIS_ONLY_DAYS })}
      >
        <Select
          value={origin}
          onChange={(e) => setAll(e.target.value as KnowledgeUploadOrigin)}
          data-testid="upload-origin"
        >
          {knowledgeUploadOrigins.map((o) => (
            <option key={o} value={o}>
              {t(`knowledge.uploads.origin.${o}`)}
            </option>
          ))}
        </Select>
      </Field>
      {needsProof && (
        <Field label={t("knowledge.uploads.proof")} hint={t("knowledge.uploads.proofHint")}>
          <Textarea rows={2} maxLength={2000} value={proof} onChange={(e) => setProof(e.target.value)} />
        </Field>
      )}
      {needsConfirm && (
        <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950/40">
          <input
            type="checkbox"
            className="mt-1"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            data-testid="upload-confirm"
          />
          <span>{declaration}</span>
        </label>
      )}
      <p className="text-xs text-slate-500">{t("knowledge.uploads.notice")}</p>
      <div className="flex flex-wrap gap-3">
        <input
          ref={filesInput}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => (add(e.target.files), (e.target.value = ""))}
          data-testid="upload-files"
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => (add(e.target.files), (e.target.value = ""))}
        />
        <Button type="button" variant="secondary" disabled={running} onClick={() => filesInput.current?.click()}>
          {t("knowledge.uploads.chooseFiles")}
        </Button>
        <Button type="button" variant="secondary" disabled={running} onClick={() => folderInput.current?.click()}>
          {t("knowledge.uploads.chooseFolder")}
        </Button>
        <Button type="button" disabled={!ready || running} onClick={() => void start()} data-testid="upload-start">
          {running
            ? t("knowledge.uploads.sending")
            : t("knowledge.uploads.start", { count: queue.filter((q) => q.state === "waiting").length })}
        </Button>
        {queue.length > 0 && !running && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setQueue((q) => q.filter((x) => x.state === "sending"))}
          >
            {t("knowledge.uploads.clear")}
          </Button>
        )}
      </div>
      {queue.length > 0 && (
        <div className="space-y-2" data-testid="upload-queue">
          <p className="text-sm font-medium">
            {t("knowledge.uploads.summary", { done: sentCount, total: queue.length, refused: refused.length })}
          </p>
          <ul className="max-h-96 space-y-1 overflow-y-auto text-sm">
            {queue.map((q) => (
              <QueueRow
                key={q.key}
                item={q}
                onOrigin={(origin) => patch(q.key, { origin })}
                onCopyProtected={() => void sendCopyProtected(q)}
              />
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

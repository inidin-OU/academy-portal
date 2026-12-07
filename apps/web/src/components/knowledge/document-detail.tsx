"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { KnowledgeDocumentDetail } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Button, ErrorText } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { isViewableType } from "@/lib/web-address";
import { DocumentHandling } from "./document-handling";
import { DocumentValidity } from "./document-validity";
import { StateExplained } from "./document-state";
import { DocumentPassages } from "./passages";
import { PeopleNote } from "./people-note";

/**
 * A document opened in the list, below its row (ADR 0494): what its status means and what is open,
 * how it is handled, what the analysis found, and the decisions on it. `version` reloads it when the
 * list refreshes (while documents are being read or analysed).
 */
export function DocumentDetail({
  token,
  id,
  version,
  onDecided,
}: {
  token: string;
  id: string;
  version: number;
  onDecided: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [doc, setDoc] = useState<KnowledgeDocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.knowledge.document(token, id).then(
      (r) => setDoc(r.document),
      (err) => setError(errorText(err)),
    );
    // errorText is recreated each render; loading follows the document.
  }, [token, id, errorText]);
  // And the list's refresh, while documents are being read or analysed.
  useEffect(load, [load, version]);

  const changed = () => {
    load();
    onDecided();
  };

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const decide = async (decision: "release" | "exclude" | "reanalyse") => {
    if (decision === "exclude" && !(await askConfirm(t("knowledge.documents.excludeConfirm")))) return;
    await run(async () => {
      await api.knowledge.decide(token, id, decision);
      changed();
    });
  };

  const reread = async () => {
    if (!(await askConfirm(t("knowledge.documents.rereadConfirm")))) return;
    await run(async () => {
      await api.knowledge.reread(token, id);
      changed();
    });
  };

  // A connector's copy-protected PDF: an administrator confirms the organisation's rights, and it is read again (ADR 0534).
  const confirmCopyProtected = async () => {
    const yes = await askConfirm(t("knowledge.documents.copyProtectedQuestion", { title: doc?.title ?? "" }), {
      confirm: t("knowledge.documents.copyProtectedConfirm"),
    });
    if (!yes) return;
    await run(async () => {
      await api.knowledge.confirmCopyProtected(token, id);
      changed();
    });
  };

  const original = () =>
    run(async () => {
      const blob = await api.knowledge.original(token, id);
      // Anything that could run script is saved rather than opened on the app's origin.
      if (!isViewableType(blob.type)) {
        saveBlob(blob, doc?.path.split(/[\\/]/).pop() || doc?.title || "original");
        return;
      }
      // Shown, not kept: the portal fetched it live through the connector.
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  if (!doc)
    return (
      <div className="p-4">
        <ErrorText error={error} />
        {!error && <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>}
      </div>
    );

  return (
    <div className="space-y-4 p-4" data-testid="knowledge-document">
      <p className="break-all text-xs text-slate-500">{`${doc.sourceName} · ${doc.path}`}</p>
      <ErrorText error={error} />
      <StateExplained doc={doc} />
      {doc.statusReason === "copy_protected" && !doc.uploaded && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void confirmCopyProtected()}
          data-testid="knowledge-copy-protected"
        >
          {t("knowledge.documents.copyProtectedConfirm")}
        </Button>
      )}
      <PeopleNote doc={doc} />
      <DocumentHandling token={token} doc={doc} onChanged={changed} />
      <p className="text-sm">{doc.summary || t("knowledge.documents.noSummary")}</p>
      <Facts doc={doc} />
      <DocumentValidity token={token} doc={doc} onChanged={changed} />
      <DocumentPassages token={token} doc={doc} />
      <Decisions
        doc={doc}
        busy={busy}
        decide={(d) => void decide(d)}
        reread={() => void reread()}
        original={() => void original()}
      />
    </div>
  );
}

/** The decisions on a document, as far as its status allows them. */
function Decisions({
  doc,
  busy,
  decide,
  reread,
  original,
}: {
  doc: KnowledgeDocumentDetail;
  busy: boolean;
  decide: (decision: "release" | "exclude" | "reanalyse") => void;
  reread: () => void;
  original: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-2">
      {doc.status === "review" && (
        <Button type="button" disabled={busy} onClick={() => decide("release")}>
          {t("knowledge.documents.release")}
        </Button>
      )}
      {(doc.status === "review" || doc.status === "ready") && (
        <Button type="button" variant="secondary" disabled={busy} onClick={() => decide("exclude")}>
          {t("knowledge.documents.exclude")}
        </Button>
      )}
      {["ready", "review", "excluded", "failed", "skipped"].includes(doc.status) && (
        <Button type="button" variant="ghost" disabled={busy} onClick={() => decide("reanalyse")}>
          {t("knowledge.documents.reanalyse")}
        </Button>
      )}
      {doc.status !== "quarantined" && (
        <Button type="button" variant="ghost" disabled={busy} onClick={reread}>
          {t("knowledge.documents.reread")}
        </Button>
      )}
      {doc.canFetch && (
        <Button type="button" variant="ghost" disabled={busy} onClick={original}>
          {t("knowledge.documents.viewOriginal")}
        </Button>
      )}
    </div>
  );
}

/** A label and its value, or nothing when there is no value. */
function Row({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "" || value === false) return null;
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr]">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}

/** What the analysis found and the source says, as label and value. */
function Facts({ doc }: { doc: KnowledgeDocumentDetail }) {
  return (
    <dl className="space-y-2">
      <Found doc={doc} />
      <FromSource doc={doc} />
    </dl>
  );
}

/** What the analysis found. */
function Found({ doc }: { doc: KnowledgeDocumentDetail }) {
  const { t } = useI18n();
  const value = doc.trainingValue && t(`knowledge.documents.value.${doc.trainingValue}`);
  const sensitivity = doc.sensitivity && t(`knowledge.documents.sensitivityLevel.${doc.sensitivity}`);
  return (
    <>
      <Row label={t("knowledge.documents.type")} value={doc.docType && t(`knowledge.documents.types.${doc.docType}`)} />
      <Row label={t("knowledge.documents.topics")} value={doc.topics.map((x) => x.name).join(", ")} />
      <Row
        label={t("knowledge.documents.trainingValue")}
        value={value && `${value}${doc.reasons?.training ? ` — ${doc.reasons.training}` : ""}`}
      />
      <Row
        label={t("knowledge.documents.sensitivity")}
        value={sensitivity && `${sensitivity}${doc.reasons?.sensitivity ? ` — ${doc.reasons.sensitivity}` : ""}`}
      />
      <Row label={t("knowledge.documents.department")} value={doc.department} />
      <Row label={t("knowledge.documents.language")} value={doc.language} />
      <Row label={t("knowledge.documents.passages")} value={String(doc.passages)} />
      <Row
        label={t("knowledge.documents.duplicate")}
        value={doc.duplicateOf && t("knowledge.documents.duplicateYes")}
      />
      <Row
        label={t("knowledge.documents.nearDuplicate")}
        value={doc.nearDuplicateOf && t("knowledge.documents.nearDuplicateOf", { title: doc.nearDuplicateOf.title })}
      />
      <Row label={t("knowledge.documents.analysed")} value={doc.analysedAt && <When at={doc.analysedAt} />} />
    </>
  );
}

/** What the source says: permissions, readers, labels, when it changed, where the original is. */
function FromSource({ doc }: { doc: KnowledgeDocumentDetail }) {
  const { t } = useI18n();
  const readers = doc.access.known
    ? doc.access.readers
        .map((r) => (r.kind === "everyone" ? t("knowledge.access.everyone") : (r.name ?? "—")))
        .join(", ") || "—"
    : t("knowledge.documents.accessUnknown");
  const labels = doc.access.labels
    .map((l) => `${l.name ?? "—"}${l.restricts ? ` (${t("knowledge.access.restrictsShort")})` : ""}`)
    .join(", ");
  return (
    <>
      <Row
        label={t("knowledge.documents.restricted")}
        value={doc.restricted && t("knowledge.documents.restrictedYes")}
      />
      <Row label={t("knowledge.documents.readers")} value={readers} />
      <Row label={t("knowledge.documents.labels")} value={labels} />
      <Row label={t("knowledge.documents.modified")} value={doc.modifiedAt && <When at={doc.modifiedAt} />} />
      <Row label={t("knowledge.documents.original")} value={doc.link && <Original link={doc.link} />} />
    </>
  );
}

function When({ at }: { at: string }) {
  const { dateTime } = useI18n();
  return <>{dateTime(at)}</>;
}

/** Where the original is: a web link, or a path (a file share) to copy. */
function Original({ link }: { link: string }) {
  return /^https?:\/\//.test(link) ? (
    <a className="break-all text-brand-600 hover:underline" href={link} target="_blank" rel="noopener noreferrer">
      {link}
    </a>
  ) : (
    <span className="break-all font-mono text-xs">{link}</span>
  );
}

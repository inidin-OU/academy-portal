"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { COLLAB_FIELDS, topics, type CollabDoc, type LabRun } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useCollab, usePeers } from "@/components/collab/use-collab";
import { PresenceBar } from "@/components/collab/presence";
import { CodeEditor } from "@/components/collab/text-editor";
import { Board } from "@/components/collab/board";
import { RunOutput } from "@/components/lab-runner";
import { Button, ErrorText } from "@/components/ui";

export default function CollabDocPage() {
  const { id: hubId, docId } = useParams<{ id: string; docId: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [meta, setMeta] = useState<{ doc: CollabDoc; hubName: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { provider, status, role } = useCollab(docId);
  const peers = usePeers(provider);
  const [run, setRun] = useState<(LabRun & { by?: string }) | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!session) return;
    api
      .collabDoc(session.token, docId)
      .then(setMeta)
      .catch((e) => setError(errorText(e)));
  }, [session, docId, errorText]);

  // Runs started by anyone in the hub show up here for everyone.
  useTopic(session && meta?.doc.kind === "code" ? topics.hub(session.user.tenantId, hubId) : null, (d) => {
    const m = d as { kind?: string; run?: LabRun; by?: string };
    if (m.kind === "lab.run" && m.run?.docId === docId) {
      setRun({ ...m.run, by: m.by });
      setRunning(false);
    }
  });

  if (error) return <ErrorText error={error} />;
  if (!meta || !provider || !session) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (status === "denied") return <ErrorText error={t("hubs.doc.noAccess")} />;
  const { doc } = meta;
  const readOnly = role === "viewer";
  const ytext = provider.doc.getText(COLLAB_FIELDS.text);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/hubs/${hubId}`} className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
            ← {meta.hubName}
          </Link>
          <h1 className="text-xl font-semibold tracking-tight break-words">{doc.title}</h1>
        </div>
        <PresenceBar peers={peers} status={status} role={role} />
      </div>

      {doc.kind === "board" ? (
        <Board provider={provider} readOnly={readOnly} peers={peers} />
      ) : doc.kind === "code" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <CodeEditor
              language={doc.language ?? "python"}
              ytext={ytext}
              awareness={provider.awareness}
              readOnly={readOnly}
              label={t("hubs.doc.codeLabel", { title: doc.title })}
              className="h-[65vh]"
            />
          </div>
          <div className="min-w-0 space-y-3">
            {!readOnly && (
              <Button
                disabled={running}
                onClick={async () => {
                  setRunning(true);
                  try {
                    await api.runDoc(session.token, docId, ytext.toString(), doc.language ?? "python");
                  } catch (e) {
                    setRunning(false);
                    setError(errorText(e));
                  }
                }}
              >
                {running ? t("hubs.doc.running") : t("hubs.doc.run")}
              </Button>
            )}
            <p className="text-xs text-slate-500">{t("hubs.doc.runHint")}</p>
            {run ? (
              <RunOutput run={run} by={run.by} />
            ) : (
              <p className="text-sm text-slate-500">{t("hubs.doc.noRuns")}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <CodeEditor
            language="markdown"
            ytext={ytext}
            awareness={provider.awareness}
            readOnly={readOnly}
            label={t("hubs.doc.textLabel", { title: doc.title })}
            className="min-h-[65vh] px-2"
          />
        </div>
      )}
    </div>
  );
}

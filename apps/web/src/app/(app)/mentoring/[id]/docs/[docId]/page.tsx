"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { COLLAB_FIELDS } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useCollab, usePeers } from "@/components/collab/use-collab";
import { PresenceBar } from "@/components/collab/presence";
import { CodeEditor } from "@/components/collab/text-editor";
import { ErrorText } from "@/components/ui";
import { EditorFrame } from "@/components/mentoring/editor-frame";

/** A shared document of a mentoring workspace: both write at the same time and see each other's cursor. */
export default function MentoringDocPage() {
  const { id, docId } = useParams<{ id: string; docId: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [doc, setDoc] = useState<{ title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { provider, status, role } = useCollab(docId);
  const peers = usePeers(provider);

  useEffect(() => {
    if (!session) return;
    api
      .mentoringLibrary(session.token, id)
      .doc(docId)
      .then((r) => setDoc(r.doc))
      .catch((e) => setError(errorText(e)));
  }, [session, id, docId, errorText]);

  if (!session) return null;
  if (!doc || !provider)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (status === "denied") return <ErrorText error={t("hubs.doc.noAccess")} />;
  const readOnly = role === "viewer";
  return (
    <EditorFrame
      workspaceId={id}
      title={doc.title}
      readOnly={readOnly}
      error={error}
      onRename={(title) =>
        api
          .mentoringLibrary(session.token, id)
          .renameDoc(docId, title)
          .then(
            () => setDoc({ title }),
            (e) => setError(errorText(e)),
          )
      }
    >
      <PresenceBar peers={peers} status={status} role={role} />
      <div className="overflow-hidden rounded-xl border border-[#e1e8f3] bg-white">
        <CodeEditor
          language="markdown"
          ytext={provider.doc.getText(COLLAB_FIELDS.text)}
          awareness={provider.awareness}
          readOnly={readOnly}
          label={t("hubs.doc.textLabel", { title: doc.title })}
          className="min-h-[65vh] px-2"
        />
      </div>
    </EditorFrame>
  );
}

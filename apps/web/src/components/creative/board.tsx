"use client";
import { AiUploadCheck } from "@/components/ai-upload";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { CreativeBoardProvider, type BoardView } from "@/lib/creative-board";
import { Button, Field, Input } from "@/components/ui";
import { saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
const Canvas = dynamic(() => import("./board-canvas"), { ssr: false });
export function CreativeBoard({
  token,
  spaceId,
  artifactId,
  title,
  busy,
  onDirty,
  onPending,
  onMeta,
  onSaveTitle,
}: {
  token: string;
  spaceId: string;
  artifactId: string;
  title: string;
  busy: boolean;
  onDirty: (v: boolean) => void;
  onPending: (v: boolean) => void;
  onMeta: (revision: number, editable: boolean, title: string) => void;
  onSaveTitle: (title: string) => Promise<void>;
}) {
  const { t } = useI18n(),
    [provider, setProvider] = useState<CreativeBoardProvider | null>(null),
    [state, setState] = useState<BoardView | null>(null);
  const [name, setName] = useState(title),
    previousTitle = useRef(title),
    latest = useRef({ token, onMeta, onPending });
  latest.current = { token, onMeta, onPending };
  useEffect(() => {
    const p = new CreativeBoardProvider(latest.current.token, spaceId, artifactId, (s) => {
      setState(s);
      latest.current.onPending(s.pending);
      if (s.ready) latest.current.onMeta(s.revision, s.editable, s.title);
    });
    setProvider(p);
    return () => p.destroy();
  }, [spaceId, artifactId]);
  useEffect(() => provider?.setToken(token), [provider, token]);
  const [aiPictures, setAiPictures] = useState(false);
  useEffect(() => {
    if (provider) provider.aiNext = aiPictures;
  }, [provider, aiPictures]);
  useEffect(() => {
    const previous = previousTitle.current;
    setName((n) => (n === previous ? title : n));
    previousTitle.current = title;
  }, [title]);
  useEffect(() => onDirty(name !== title), [name, title, onDirty]);
  const writable = !!state?.ready && state.editable && !["blocked", "invalid"].includes(state.status);
  return (
    <div className="min-w-0 space-y-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void onSaveTitle(name);
        }}
      >
        <Field label={t("creative.artifacts.name")}>
          <Input
            required
            maxLength={200}
            value={name}
            disabled={!writable || busy}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {writable && <Button disabled={busy || !name.trim() || name === title}>{t("creative.text.saveTitle")}</Button>}
      </form>
      <p role="status" data-testid="creative-board-status" className="text-sm text-slate-500">
        {t(
          `creative.board.${!state ? "connecting" : state.status === "live" ? (state.pending ? "saving" : "saved") : state.status}`,
        )}
      </p>
      <p className="text-xs text-slate-500">{t("creative.board.hint")}</p>
      {writable && (
        <AiUploadCheck
          checked={aiPictures}
          onChange={setAiPictures}
          label={t("common.aiUpload.pictures")}
          hint={t("common.aiUpload.picturesHint")}
        />
      )}
      {state?.ready && (
        <Canvas
          tall
          scene={state.scene}
          name={name}
          editable={writable}
          onChange={(elements, files) => provider?.change(elements, files)}
        />
      )}
      {!!state?.conflicts.length && (
        <div role="alert" className="space-y-2 text-sm text-amber-700">
          <p>{t("creative.board.conflict")}</p>
          <Button variant="ghost" onClick={() => provider?.dismissConflicts()}>
            {t("creative.board.acknowledge")}
          </Button>
        </div>
      )}
      {state?.pending && (
        <Button
          variant="secondary"
          onClick={() =>
            saveBlob(
              new Blob([JSON.stringify(provider?.scene, null, 2)], { type: "application/json" }),
              "creative-board-" + artifactId + ".json",
            )
          }
        >
          {t("creative.board.download")}
        </Button>
      )}
    </div>
  );
}

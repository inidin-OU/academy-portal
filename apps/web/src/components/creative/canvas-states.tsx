"use client";
import { useEffect, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { CreativeBoardScene, CreativeVersion } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { CanvasVersion } from "./canvas-review";
import { askConfirm } from "@/components/dialogs";

/**
 * The states kept of a canvas (ADR 0112): with "Keep state" and with every submission. Each can be
 * looked at, and brought back onto the canvas; the canvas as it is then is kept first, so bringing
 * back an older state loses nothing.
 */
export function CanvasStates({
  token,
  spaceId,
  artifactId,
  canvas,
  writable,
  keep,
  close,
}: {
  token: string;
  spaceId: string;
  artifactId: string;
  canvas: ExcalidrawImperativeAPI;
  writable: boolean;
  keep: (label: string) => Promise<CreativeVersion>;
  close: () => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const client = api.creative(token);
  const nameOf = (v: CreativeVersion) => v.label ?? t("creative.canvasPreview.state", { n: v.number });
  const [list, setList] = useState<CreativeVersion[] | null>(null),
    [open, setOpen] = useState<{ version: CreativeVersion; content: Record<string, unknown> } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void api
      .creative(token)
      .versions(spaceId, artifactId)
      .then(
        (r) => {
          if (live) setList(r.versions);
        },
        (e) => {
          if (live) setError(errorText(e));
        },
      );
    return () => {
      live = false;
    };
  }, [token, spaceId, artifactId, errorText]);
  const show = async (v: CreativeVersion) => {
    setBusy(true);
    setError(null);
    try {
      const d = await client.version(spaceId, artifactId, v.id);
      setOpen({ version: d.version, content: d.content });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const restore = async (v: CreativeVersion) => {
    if (!(await askConfirm(t("creative.canvasPreview.restoreConfirm", { n: v.number })))) return;
    setBusy(true);
    setError(null);
    try {
      const [{ content }, before] = [
        await client.version(spaceId, artifactId, v.id),
        await keep(t("creative.canvasPreview.beforeRestore", { name: nameOf(v) })),
      ];
      const scene = content as unknown as CreativeBoardScene;
      const { CaptureUpdateAction, newElementWith } = await import("@excalidraw/excalidraw");
      const now = canvas.getSceneElementsIncludingDeleted(),
        here = new Set(now.map((e) => e.id));
      const saved = new Map(scene.elements.map((e) => [e.id, e]));
      // What was there then wins over what is there now: newer versions of the same parts, the rest set aside.
      const bump = (e: Record<string, unknown>, after: number) => ({
        ...e,
        isDeleted: false,
        version: after + 1,
        versionNonce: Math.floor(Math.random() * 2_147_483_647),
        updated: Date.now(),
      });
      const out = [
        ...now.map((e) =>
          saved.has(e.id)
            ? bump(
                saved.get(e.id) as unknown as Record<string, unknown>,
                Math.max(e.version, Number(saved.get(e.id)!.version) || 1),
              )
            : e.isDeleted
              ? e
              : newElementWith(e, { isDeleted: true }),
        ),
        ...scene.elements
          .filter((e) => !here.has(e.id))
          .map((e) => bump(e as unknown as Record<string, unknown>, Number(e.version) || 1)),
      ];
      if (Object.keys(scene.files ?? {}).length) canvas.addFiles(Object.values(scene.files) as never);
      canvas.updateScene({ elements: out as never, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      setOpen(null);
      setDone(t("creative.canvasPreview.restored", { name: nameOf(v), kept: nameOf(before) }));
      setList((await client.versions(spaceId, artifactId)).versions);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const when = (v: CreativeVersion) => dateTime(v.createdAt);
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const rename = async () => {
    if (!renaming) return;
    setBusy(true);
    setError(null);
    try {
      const { version } = await client.renameVersion(spaceId, artifactId, renaming.id, renaming.label.trim());
      setList((l) => l?.map((x) => (x.id === version.id ? version : x)) ?? l);
      setOpen((o) => (o?.version.id === version.id ? { ...o, version } : o));
      setRenaming(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="max-h-80 w-72 overflow-auto rounded-md border border-[#ececf4] bg-[#f6f6f9] p-2 text-[13px] shadow-lg dark:border-[#2e2d39] dark:bg-[#232329]">
        <p className="mb-2 text-xs text-slate-500">{t("creative.canvasPreview.statesHint")}</p>
        <ErrorText error={error} />
        {done && (
          <p role="status" className="mb-2 rounded bg-emerald-50 p-2 text-xs text-emerald-900">
            {done}
          </p>
        )}
        {list && !list.length && <p className="text-slate-500">{t("creative.canvasPreview.noStates")}</p>}
        <ul className="space-y-1">
          {list?.map((v) => (
            <li
              key={v.id}
              className="flex items-center gap-1 rounded px-1 py-1 hover:bg-[#e0dfff] dark:hover:bg-[#31303b]"
            >
              {renaming?.id === v.id ? (
                <form
                  className="flex min-w-0 flex-1 gap-1"
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename();
                  }}
                >
                  <input
                    autoFocus
                    maxLength={200}
                    value={renaming.label}
                    onChange={(e) => setRenaming({ id: v.id, label: e.target.value })}
                    aria-label={t("creative.canvasPreview.stateName")}
                    className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1 py-0.5 text-[13px] dark:border-slate-600 dark:bg-slate-900"
                  />
                  <button type="submit" disabled={busy} className="rounded bg-teal-600 px-2 text-xs text-white">
                    {t("creative.canvasPreview.saveName")}
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className="min-w-0 flex-1 truncate text-left"
                    onClick={() => void show(v)}
                    title={nameOf(v)}
                  >
                    <span className="font-medium">{nameOf(v)}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {t("creative.canvasPreview.state", { n: v.number })} · {when(v)}
                      {v.title && v.title !== "Canvas" ? " · " + v.title : ""}
                    </span>
                  </button>
                  {writable && (
                    <button
                      type="button"
                      disabled={busy}
                      title={t("creative.canvasPreview.rename")}
                      aria-label={t("creative.canvasPreview.rename")}
                      className="shrink-0 rounded px-1 text-slate-500 hover:text-slate-900"
                      onClick={() => setRenaming({ id: v.id, label: v.label ?? "" })}
                    >
                      ✎
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        <button type="button" className="mt-2 text-xs text-slate-500 underline" onClick={close}>
          {t("creative.canvasPreview.cancel")}
        </button>
      </div>
      {open && (
        <div
          role="dialog"
          aria-label={nameOf(open.version)}
          className="fixed inset-4 z-[1000] flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-950"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setOpen(null);
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate font-semibold">
              {nameOf(open.version)} · {when(open.version)}
            </h3>
            {writable && (
              <Button disabled={busy} onClick={() => void restore(open.version)}>
                {t("creative.canvasPreview.restore")}
              </Button>
            )}
            <Button variant="ghost" onClick={() => setOpen(null)}>
              {t("creative.canvasPreview.closeState")}
            </Button>
          </div>
          <ErrorText error={error} />
          <div className="min-h-0 flex-1">
            <CanvasVersion
              scene={open.content as unknown as CreativeBoardScene}
              title={open.version.title}
              place={{ token, spaceId, artifactId, versionId: open.version.id }}
            />
          </div>
        </div>
      )}
    </>
  );
}

"use client";

/** Content linked to a node: the list to pick from and what a node has attached. */

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import Link from "next/link";
import { useContext, useState, type DragEvent } from "react";
import { type DiagramContent, type DiagramFile } from "@academy/contracts";
import { Button, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Icon } from "../look";
import { type ShapeData } from "../model";
import { askConfirm } from "@/components/dialogs";
import { Attach, linkKey, KIND_ICON, HREF, Section } from "./common";

/** Search through the content one can link, leaving out what is linked already. */
export function ContentList({
  exclude,
  onPick,
  onDragStart,
}: {
  exclude?: Set<string>;
  onPick: (c: DiagramContent) => void;
  onDragStart?: (e: DragEvent, c: DiagramContent) => void;
}) {
  const { t } = useI18n();
  const attach = useContext(Attach);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const items = (attach?.content ?? []).filter(
    (c) => !exclude?.has(linkKey(c)) && (!q || c.title.toLowerCase().includes(q)),
  );
  return (
    <div className="space-y-2">
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("diagrams.content.search")}
        aria-label={t("diagrams.content.search")}
        className="py-1.5 text-sm"
      />
      {attach?.content === null ? (
        <p className="text-xs text-slate-500">{t("common.loading")}</p>
      ) : items.length ? (
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {items.slice(0, 60).map((c) => (
            <li key={linkKey(c)}>
              <button
                type="button"
                draggable={Boolean(onDragStart)}
                onDragStart={onDragStart ? (e) => onDragStart(e, c) : undefined}
                onClick={() => onPick(c)}
                className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-left text-xs hover:border-teal-500 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900"
              >
                <Icon name={KIND_ICON[c.kind]} className="size-4 text-brand-600" />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-[10px] text-slate-500 uppercase">
                  {t(`diagrams.content.kinds.${c.kind}`)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500">{t("diagrams.content.empty")}</p>
      )}
    </div>
  );
}

/** Academy content and files of one node. */
export function Attached({ data, onPatch }: { data: ShapeData; onPatch: (patch: Partial<ShapeData>) => void }) {
  const { t, number } = useI18n();
  const attach = useContext(Attach);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [ai, setAi] = useState(false);
  if (!attach) return null;
  const size = (b: number) =>
    b >= 1e6 ? `${number(b / 1e6, { maximumFractionDigits: 1 })} MB` : `${number(Math.max(1, Math.round(b / 1e3)))} KB`;
  const files = data.files.map((id) => attach.files.get(id)).filter((f): f is DiagramFile => Boolean(f));
  return (
    <>
      <Section title={t("diagrams.content.title")}>
        {data.links.length ? (
          <ul className="space-y-1.5">
            {data.links.map((l) => {
              const c = attach.linked.get(linkKey(l));
              return (
                <li
                  key={linkKey(l)}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 dark:border-slate-700"
                >
                  <Icon name={KIND_ICON[l.kind]} className="size-4 text-brand-600" />
                  {c ? (
                    <Link
                      href={HREF[l.kind](l.id)}
                      target="_blank"
                      rel="noopener"
                      className="min-w-0 flex-1 truncate text-xs font-medium hover:text-brand-600"
                    >
                      {c.title}
                    </Link>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-xs text-slate-400 italic">
                      {t("diagrams.content.gone")}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={t("diagrams.content.unlink")}
                    title={t("diagrams.content.unlink")}
                    onClick={() => onPatch({ links: data.links.filter((x) => linkKey(x) !== linkKey(l)) })}
                    className="grid size-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  >
                    <Icon name="x" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{t("diagrams.content.none")}</p>
        )}
        {picking ? (
          <>
            <ContentList
              exclude={new Set(data.links.map(linkKey))}
              onPick={(c) => {
                attach.remember(c);
                onPatch({ links: [...data.links, { kind: c.kind, id: c.id }].slice(0, 10) });
                setPicking(false);
              }}
            />
            <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => setPicking(false)}>
              {t("diagrams.panel.cancel")}
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            className="px-2.5 py-1 text-xs"
            disabled={data.links.length >= 10}
            onClick={() => {
              attach.loadContent();
              setPicking(true);
            }}
          >
            <Icon name="link" className="size-3.5" />
            {t("diagrams.content.add")}
          </Button>
        )}
      </Section>
      <Section title={t("diagrams.files.title")}>
        {files.length > 0 && (
          <ul className="space-y-1.5">
            {files.map((f) => (
              <li
                key={f.id}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 dark:border-slate-700"
              >
                <Icon name="file" className="size-4 text-slate-500" />
                <button
                  type="button"
                  onClick={() => attach.download(f)}
                  title={t("diagrams.files.download")}
                  className="min-w-0 flex-1 truncate text-left text-xs font-medium hover:text-brand-600"
                >
                  {f.filename}
                </button>
                <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">{size(f.sizeBytes)}</span>
                <AiFileBadge ai={f.aiGenerated} />
                <button
                  type="button"
                  aria-label={t("diagrams.files.remove", { name: f.filename })}
                  title={t("diagrams.files.remove", { name: f.filename })}
                  onClick={async () => {
                    if (!(await askConfirm(t("diagrams.files.removeConfirm", { name: f.filename })))) return;
                    await attach.removeFile(f.id);
                    onPatch({ files: data.files.filter((x) => x !== f.id) });
                  }}
                  className="grid size-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-red-600"
                >
                  <Icon name="x" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-teal-500 hover:text-teal-700 ${uploading || data.files.length >= 20 ? "pointer-events-none opacity-50" : ""}`}
        >
          <Icon name="upload" className="size-3.5" />
          {uploading ? t("diagrams.files.uploading") : t("diagrams.files.add")}
          <input
            type="file"
            multiple
            className="sr-only"
            disabled={uploading || data.files.length >= 20}
            onChange={async (e) => {
              const chosen = [...(e.target.files ?? [])].slice(0, 20 - data.files.length);
              e.target.value = "";
              if (!chosen.length) return;
              setUploading(true);
              const added: string[] = [];
              for (const file of chosen) {
                const saved = await attach.upload(file, ai);
                if (saved) added.push(saved.id);
              }
              setUploading(false);
              if (added.length) onPatch({ files: [...data.files, ...added] });
            }}
          />
        </label>
        <AiUploadCheck checked={ai} onChange={setAi} disabled={uploading} />
        <p className="text-xs text-slate-500">{t("diagrams.files.hint")}</p>
      </Section>
    </>
  );
}

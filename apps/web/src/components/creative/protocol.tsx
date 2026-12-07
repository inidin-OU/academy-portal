"use client";
import { useEffect, useState } from "react";
import type { CreativeArtifactDetail, CreativeProtocolContent, KitItem, ProtocolEntry } from "@academy/contracts";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";

const IMAGES = ["image/png", "image/jpeg", "image/webp"];
/**
 * Work log of analogue work (ADR 0086): each entry has photos of this draft, a short text and the
 * kit's materials used. Photos are uploaded first, then picked for an entry.
 */
export function CreativeProtocol({
  token,
  spaceId,
  data,
  busy,
  onDirty,
  onUpload,
  onSave,
}: {
  token: string;
  spaceId: string;
  data: CreativeArtifactDetail;
  busy: boolean;
  onDirty: (v: boolean) => void;
  onUpload: (file: File) => Promise<void>;
  onSave: (body: { content: CreativeProtocolContent }) => Promise<void>;
}) {
  const { t, dateTime } = useI18n(),
    a = data.artifact;
  const entries = ((data.content as Partial<CreativeProtocolContent>).entries ?? []) as ProtocolEntry[];
  const [items, setItems] = useState<KitItem[]>([]),
    [urls, setUrls] = useState<Record<string, string>>({});
  const [text, setText] = useState(""),
    [photos, setPhotos] = useState<string[]>([]),
    [used, setUsed] = useState<number[]>([]);
  const images = data.assets.filter((f) => IMAGES.includes(f.mime));
  // An upload adds a file without a new revision, so the photos load again when their list changes.
  const imageIds = images.map((f) => f.id).join(",");
  useEffect(() => {
    let active = true;
    if (a.projectId)
      void api
        .creative(token)
        .projectKit(spaceId, a.projectId)
        .then(
          (r) => {
            if (active) setItems(r.kit?.kit.items ?? []);
          },
          () => {},
        );
    return () => {
      active = false;
    };
  }, [token, spaceId, a.projectId]);
  useEffect(() => {
    let active = true;
    const made: string[] = [];
    void Promise.all(
      images.map(async (f) => {
        const blob = await api.creative(token).downloadAsset(spaceId, a.id, f.id);
        const url = URL.createObjectURL(blob);
        made.push(url);
        return [f.id, url] as const;
      }),
    ).then(
      (pairs) => {
        if (active) setUrls(Object.fromEntries(pairs));
      },
      () => {},
    );
    return () => {
      active = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `images` is rebuilt on every render; `imageIds` stands for it, so the photos load again only when the files themselves change.
  }, [token, spaceId, a.id, a.revision, imageIds]);
  const edit = (nextText: string, nextPhotos: string[], nextUsed: number[]) => {
    setText(nextText);
    setPhotos(nextPhotos);
    setUsed(nextUsed);
    onDirty(!!nextText || nextPhotos.length > 0 || nextUsed.length > 0);
  };
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const add = () =>
    onSave({
      content: {
        entries: [
          ...entries,
          { id: crypto.randomUUID(), at: new Date().toISOString(), text, assetIds: photos, materials: used },
        ],
      },
    });
  const remove = (id: string) => onSave({ content: { entries: entries.filter((e) => e.id !== id) } });
  return (
    <div className="space-y-4">
      <h3 className="break-words text-lg font-semibold">{a.title}</h3>
      <p className="text-sm text-slate-500">{t("creative.protocol.hint")}</p>
      {!entries.length && <p className="text-sm text-slate-500">{t("creative.protocol.empty")}</p>}
      <ol className="space-y-3">
        {entries.map((e, n) => (
          <li key={e.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {t("creative.protocol.step", { n: n + 1 })} · {dateTime(e.at)}
              </span>
              {a.editable && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (await askConfirm(t("creative.protocol.removeConfirm"))) void remove(e.id);
                  }}
                >
                  {t("creative.removeItem")}
                </Button>
              )}
            </div>
            {e.text && <p className="whitespace-pre-wrap break-words text-sm">{e.text}</p>}
            {e.assetIds.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {e.assetIds.map((id) =>
                  urls[id] ? (
                    <img
                      key={id}
                      src={urls[id]}
                      alt={data.assets.find((f) => f.id === id)?.filename ?? ""}
                      className="h-28 rounded-lg object-cover"
                    />
                  ) : null,
                )}
              </div>
            )}
            {e.materials.length > 0 && (
              <p className="text-xs text-slate-500">
                {t("creative.protocol.used")}:{" "}
                {e.materials
                  .map((i) => items[i]?.name)
                  .filter(Boolean)
                  .join(", ")}
              </p>
            )}
          </li>
        ))}
      </ol>
      {a.editable && (
        <div className="space-y-3 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-600">
          <h4 className="font-semibold">{t("creative.protocol.newEntry")}</h4>
          <Field label={t("creative.protocol.photo")}>
            <Input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void onUpload(file);
              }}
            />
          </Field>
          {images.length > 0 && (
            <fieldset>
              <legend className="text-sm font-medium">{t("creative.protocol.pickPhotos")}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {images.map((f) => (
                  <label
                    key={f.id}
                    className={`cursor-pointer rounded-lg border-2 p-1 ${photos.includes(f.id) ? "border-brand-500" : "border-transparent"}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={photos.includes(f.id)}
                      onChange={() => edit(text, toggle(photos, f.id), used)}
                    />
                    {urls[f.id] ? (
                      <img src={urls[f.id]} alt={f.filename} className="h-20 rounded object-cover" />
                    ) : (
                      <span className="text-xs">{f.filename}</span>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Field label={t("creative.protocol.text")}>
            <Textarea
              maxLength={5000}
              value={text}
              disabled={busy}
              onChange={(e) => edit(e.target.value, photos, used)}
            />
          </Field>
          {items.length > 0 && (
            <fieldset>
              <legend className="text-sm font-medium">{t("creative.protocol.materials")}</legend>
              <div className="mt-2 flex flex-wrap gap-3">
                {items.map((i, n) => (
                  <label key={n} className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={used.includes(n)}
                      disabled={busy}
                      onChange={() => edit(text, photos, toggle(used, n))}
                    />
                    {i.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Button
            disabled={busy || (!text.trim() && !photos.length)}
            onClick={() => void add().then(() => edit("", [], []))}
          >
            {t("creative.protocol.add")}
          </Button>
        </div>
      )}
    </div>
  );
}

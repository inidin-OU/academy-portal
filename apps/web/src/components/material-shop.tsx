"use client";
import { AiUploadCheck } from "@/components/ai-upload";
import { useRef, useState } from "react";
import { materialPictureByAi, materialPictureUrl, type MaterialLinkFound } from "@academy/contracts";
import { Button, Field, Input } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * A thing's picture, served by the platform (ADR 0199); a grey box when it has none. A picture made
 * with AI always shows the mark (ADR 0210).
 */
export function MaterialThumb({ picture, size = "h-12 w-12" }: { picture: string | null; size?: string }) {
  const { t } = useI18n();
  if (!picture) return <span aria-hidden className={`${size} shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800`} />;
  const ai = materialPictureByAi(picture);
  return (
    <span className={`relative ${size} shrink-0`}>
      <img
        src={apiUrl(materialPictureUrl(picture))}
        alt={ai ? t("creative.catalog.aiPicture") : ""}
        title={ai ? t("creative.catalog.aiPicture") : undefined}
        className="h-full w-full rounded-lg object-cover"
      />
      {ai && (
        <span
          aria-hidden
          className="absolute bottom-0.5 right-0.5 rounded bg-slate-900/70 px-1 text-[9px] font-semibold leading-tight text-white"
        >
          {t("creative.catalog.aiShort")}
        </span>
      )}
    </span>
  );
}

/**
 * Where a thing can be bought and what it looks like (ADR 0199): a shop's page, whose title, price
 * and picture can be read once, and a picture of its own to upload instead. `found` hands the page's
 * details to the form, which fills what is still empty.
 */
export function MaterialShopFields({
  link,
  picture,
  busy,
  change,
  upload,
  lookup,
  found,
}: {
  link: string | null;
  picture: string | null;
  busy?: boolean;
  change: (patch: { link?: string | null; picture?: string | null }) => void;
  /** `ai`: its uploader says a model made the picture (ADR 0317). */
  upload: (file: File, ai?: boolean) => Promise<{ picture: string }>;
  lookup: (url: string) => Promise<{ found: MaterialLinkFound }>;
  found?: (f: MaterialLinkFound) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const file = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false),
    [note, setNote] = useState<string | null>(null),
    [ai, setAi] = useState(false);
  const off = busy || working;
  const valid = !!link && /^https?:\/\/\S+\.\S+/.test(link);
  const run = async (fn: () => Promise<void>) => {
    setWorking(true);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setWorking(false);
    }
  };
  return (
    <div className="grid gap-2 sm:grid-cols-[auto_1fr] sm:items-end">
      <div className="flex items-end gap-2">
        <MaterialThumb picture={picture} size="h-16 w-16" />
        <div className="flex flex-col gap-1">
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void run(async () => change({ picture: (await upload(f, ai)).picture }));
            }}
          />
          <Button type="button" variant="ghost" disabled={off} onClick={() => file.current?.click()}>
            {t(picture ? "creative.catalog.otherPicture" : "creative.catalog.uploadPicture")}
          </Button>
          {picture && (
            <Button type="button" variant="ghost" disabled={off} onClick={() => change({ picture: null })}>
              {t("creative.catalog.removePicture")}
            </Button>
          )}
          <AiUploadCheck checked={ai} onChange={setAi} disabled={off} />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[12rem] flex-1">
          <Field label={t("creative.catalog.link")} hint={t("creative.catalog.linkHint")}>
            <Input
              type="url"
              inputMode="url"
              maxLength={2000}
              placeholder="https://"
              value={link ?? ""}
              disabled={off}
              onChange={(e) => change({ link: e.target.value.trim() || null })}
            />
          </Field>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={off || !valid}
          onClick={() =>
            void run(async () => {
              const { found: f } = await lookup(link!);
              if (f.picture && !picture) change({ picture: f.picture });
              found?.(f);
              setNote(
                f.title || f.picture || f.priceCents !== null
                  ? t("creative.catalog.readFromLink", { site: f.site })
                  : t("creative.catalog.nothingFromLink", { site: f.site }),
              );
            })
          }
        >
          {t(working ? "creative.catalog.reading" : "creative.catalog.fromLink")}
        </Button>
      </div>
      {note && (
        <p role="status" className="text-xs text-slate-500 sm:col-span-2">
          {note}
        </p>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type {
  CourseDetail,
  CoverCredit,
  ImageGenerator,
  ImageSources,
  StockImage,
  StockProvider,
} from "@academy/contracts";
import { PROVIDER_NAMES } from "@/components/integration-settings";
import { Button, buttonClass, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api, apiUrl } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ProxiedImage } from "@/components/signed-in-media";

const SMALL = "px-2.5 py-1 text-xs";
const LIBRARY_HOME: Record<StockProvider, string> = {
  pexels: "https://www.pexels.com",
  pixabay: "https://pixabay.com",
};

/** "Photo: Anna Muster / Pexels" or "AI-generated · FLUX.2" under a cover. */
export function CoverCreditLine({ credit, className = "" }: { credit: CoverCredit | null; className?: string }) {
  const { t } = useI18n();
  if (!credit) return null;
  if (credit.source === "ai")
    return (
      <p className={`text-xs text-slate-500 ${className}`}>
        {t("common.aiGenerated", { provider: credit.generator ?? "AI" })}
      </p>
    );
  const library = credit.source === "pexels" ? "Pexels" : "Pixabay";
  return (
    <p className={`text-xs text-slate-500 ${className}`}>
      {t("author.cover.photoBy")}{" "}
      {credit.authorUrl ? (
        <a href={credit.authorUrl} target="_blank" rel="noreferrer" className="underline">
          {credit.author}
        </a>
      ) : (
        credit.author
      )}{" "}
      /{" "}
      <a href={credit.pageUrl ?? LIBRARY_HOME[credit.source]} target="_blank" rel="noreferrer" className="underline">
        {library}
      </a>
    </p>
  );
}

/** Find a free photo in a connected library; choosing one downloads it as the cover. */
function StockSearch({
  course,
  sources,
  onChange,
  onClose,
}: {
  course: CourseDetail;
  sources: StockProvider[];
  onChange: (c: CourseDetail) => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [provider, setProvider] = useState<StockProvider>(sources[0]!);
  const [q, setQ] = useState(course.title.slice(0, 100));
  const [items, setItems] = useState<StockImage[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function search(e?: FormEvent, next = 1) {
    e?.preventDefault();
    if (!session || q.trim().length < 2) return;
    setBusy("search");
    setError(null);
    try {
      const r = await api.searchImages(session.token, { provider, q: q.trim(), page: next, locale });
      setItems((all) => (next > 1 && all ? [...all, ...r.items] : r.items));
      setPage(next);
      setMore(r.hasMore);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function choose(img: StockImage) {
    if (!session) return;
    setBusy(img.id);
    setError(null);
    try {
      onChange((await api.coverFromStock(session.token, course.id, { provider: img.provider, id: img.id })).course);
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <form onSubmit={(e) => void search(e)} className="flex flex-wrap items-end gap-2">
        {sources.length > 1 && (
          <Field label={t("author.cover.library")}>
            <Select value={provider} onChange={(e) => setProvider(e.target.value as StockProvider)}>
              {sources.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_NAMES[p]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="min-w-48 flex-1">
          <Field label={t("author.cover.searchLabel")}>
            <Input
              value={q}
              maxLength={100}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("author.cover.searchPlaceholder")}
            />
          </Field>
        </div>
        <Button type="submit" variant="secondary" disabled={busy !== null || q.trim().length < 2}>
          {busy === "search" ? t("author.cover.searching") : t("author.cover.search")}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </form>
      {items && items.length === 0 && <p className="text-sm text-slate-500">{t("author.cover.noResults")}</p>}
      {items && items.length > 0 && (
        <>
          <ul className="grid max-h-[28rem] grid-cols-2 gap-2 overflow-auto sm:grid-cols-3">
            {items.map((img) => (
              <li key={`${img.provider}-${img.id}`}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void choose(img)}
                  title={t("author.cover.use")}
                  className="group block w-full overflow-hidden rounded-lg border border-slate-200 text-left hover:border-teal-500 disabled:opacity-60 dark:border-slate-700"
                >
                  <ProxiedImage
                    src={img.thumbUrl}
                    alt={img.alt}
                    lazy
                    className="aspect-video w-full bg-slate-100 object-cover dark:bg-slate-800"
                  />
                  <span className="block truncate px-2 py-1 text-xs text-slate-500">
                    {busy === img.id ? t("author.cover.downloading") : img.author}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              {t("author.cover.photosFrom")}{" "}
              <a href={LIBRARY_HOME[provider]} target="_blank" rel="noreferrer" className="underline">
                {PROVIDER_NAMES[provider]}
              </a>
              . {t("author.cover.license")}
            </span>
            {more && (
              <Button
                type="button"
                variant="ghost"
                className={SMALL}
                disabled={busy !== null}
                onClick={() => void search(undefined, page + 1)}
              >
                {t("author.cover.more")}
              </Button>
            )}
          </div>
        </>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** Describe a picture, see what the AI makes, and take it as the cover or try again. */
function GenerateCover({
  course,
  sources,
  onChange,
  onClose,
}: {
  course: CourseDetail;
  sources: ImageGenerator[];
  onChange: (c: CourseDetail) => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [provider, setProvider] = useState<ImageGenerator>(sources[0]!);
  const [prompt, setPrompt] = useState(`${course.title}${course.summary ? `: ${course.summary}` : ""}`.slice(0, 1000));
  const [draft, setDraft] = useState<{ url: string; generator: string } | null>(null);
  const [busy, setBusy] = useState<"make" | "take" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function make(e?: FormEvent) {
    e?.preventDefault();
    if (!session || prompt.trim().length < 3) return;
    setBusy("make");
    setError(null);
    try {
      const r = await api.generateCover(session.token, course.id, { provider, prompt: prompt.trim() });
      setDraft({ url: r.draftUrl, generator: r.generator });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function take() {
    if (!session || !draft) return;
    setBusy("take");
    setError(null);
    try {
      onChange((await api.takeCoverDraft(session.token, course.id, draft.generator)).course);
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  return (
    <form
      onSubmit={(e) => void make(e)}
      className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
    >
      {sources.length > 1 && (
        <Field label={t("author.cover.generator")}>
          <Select value={provider} onChange={(e) => setProvider(e.target.value as ImageGenerator)}>
            {sources.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_NAMES[p]}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label={t("author.cover.describe")} hint={t("author.cover.describeHint")}>
        <Textarea rows={3} maxLength={1000} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </Field>
      {draft && (
        <img
          src={apiUrl(draft.url)}
          alt={t("author.cover.draftAlt")}
          className="aspect-video w-full rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {draft && (
          <Button type="button" disabled={busy !== null} onClick={() => void take()}>
            {busy === "take" ? t("author.cover.taking") : t("author.cover.take")}
          </Button>
        )}
        <Button type="submit" variant="secondary" disabled={busy !== null || prompt.trim().length < 3}>
          {busy === "make" ? t("author.cover.making") : draft ? t("author.cover.again") : t("author.cover.make")}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </div>
      <p className="text-xs text-slate-500">
        {busy === "make" ? t("author.cover.makingHint") : t("author.cover.costHint")}
      </p>
      <ErrorText error={error} />
    </form>
  );
}

/** Course editor → cover: besides uploading, a free photo from a library or a picture made by AI. */
export function CoverSources({
  course,
  onChange,
  disabled,
}: {
  course: CourseDetail;
  onChange: (c: CourseDetail) => void;
  disabled: boolean;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [sources, setSources] = useState<ImageSources | null>(null);
  const [open, setOpen] = useState<"stock" | "ai" | null>(null);
  useEffect(() => {
    if (session) api.imageSources(session.token).then(setSources, () => setSources({ generators: [], stock: [] }));
  }, [session]);
  if (!session || !sources) return null;
  const none = !sources.stock.length && !sources.generators.length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {sources.stock.length > 0 && (
          <Button variant="secondary" disabled={disabled} onClick={() => setOpen(open === "stock" ? null : "stock")}>
            {t("author.cover.findPhoto")}
          </Button>
        )}
        {sources.generators.length > 0 && (
          <Button variant="secondary" disabled={disabled} onClick={() => setOpen(open === "ai" ? null : "ai")}>
            {t("author.cover.makeWithAi")}
          </Button>
        )}
        {none && can(session.user, "manageOrg") && (
          <Link href="/admin/integrations" className={buttonClass("ghost", "text-sm")}>
            {t("author.cover.connectSources")}
          </Link>
        )}
      </div>
      {none && !can(session.user, "manageOrg") && (
        <p className="text-xs text-slate-500">{t("author.cover.askAdmin")}</p>
      )}
      {open === "stock" && (
        <StockSearch course={course} sources={sources.stock} onChange={onChange} onClose={() => setOpen(null)} />
      )}
      {open === "ai" && (
        <GenerateCover course={course} sources={sources.generators} onChange={onChange} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

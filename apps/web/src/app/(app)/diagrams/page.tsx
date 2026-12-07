"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormDialog } from "@/components/form-dialog";
import type { DiagramSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Input } from "@/components/ui";
import { DiagramThumb, TEMPLATES, TEMPLATE_TYPE, starterDoc, type Template } from "@/components/diagram/look";
import { askConfirm } from "@/components/dialogs";

const SMALL = "px-2.5 py-1 text-xs";

/** The organisation's diagrams: start one from a template (with a small example or empty), open, rename or delete them. */
export default function DiagramsPage() {
  const { session } = useAuth();
  const { t, date, number, locale } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [diagrams, setDiagrams] = useState<DiagramSummary[] | null>(null);
  const [busy, setBusy] = useState<Template | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = can(session?.user, "teach");

  useEffect(() => {
    if (!session || !allowed) return;
    api.diagrams(session.token).then(
      (r) => setDiagrams(r.diagrams),
      (e) => setError(errorText(e)),
    );
  }, [session, allowed, errorText]);

  async function create(template: Template, example: boolean) {
    if (!session) return;
    setBusy(template);
    setError(null);
    try {
      const { diagram } = await api.createDiagram(session.token, {
        title: t(`diagrams.types.${template}`),
        type: TEMPLATE_TYPE[template],
        doc: example ? starterDoc(template, t, locale) : undefined,
      });
      router.push(`/diagrams/${diagram.id}`);
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  async function rename() {
    if (!session || !renaming) return;
    const { id, title: next } = renaming;
    setRenaming(null);
    if (!next.trim() || next.trim() === diagrams?.find((d) => d.id === id)?.title) return;
    try {
      const { diagram } = await api.updateDiagram(session.token, id, { title: next.trim() });
      setDiagrams(
        (list) =>
          list?.map((d) => (d.id === id ? { ...d, title: diagram.title, updatedAt: diagram.updatedAt } : d)) ?? null,
      );
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function remove(d: DiagramSummary) {
    if (!session || !(await askConfirm(t("diagrams.deleteConfirm", { title: d.title })))) return;
    try {
      await api.deleteDiagram(session.token, d.id);
      setDiagrams((list) => list?.filter((x) => x.id !== d.id) ?? null);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const money = (n: number) => number(n, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

  if (!session) return null;
  if (!allowed) return <p className="text-sm text-slate-500">{t("diagrams.onlyTeachers")}</p>;

  const gallery = (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
      {TEMPLATES.map((type) => (
        <li
          key={type}
          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void create(type, true)}
            className="block w-full text-left disabled:opacity-60"
          >
            <DiagramThumb
              type={type}
              className="block aspect-[200/110] w-full border-b border-slate-200 bg-slate-50 dark:border-slate-700"
            />
            <span className="block px-4 pt-3 font-medium">{t(`diagrams.types.${type}`)}</span>
            <span className="block px-4 text-xs text-slate-500">{t(`diagrams.typeHints.${type}`)}</span>
          </button>
          <div className="flex gap-2 px-4 pt-2 pb-4">
            <Button className={SMALL} disabled={busy !== null} onClick={() => void create(type, true)}>
              {busy === type ? t("diagrams.start.creating") : t("diagrams.start.example")}
            </Button>
            <Button variant="ghost" className={SMALL} disabled={busy !== null} onClick={() => void create(type, false)}>
              {t("diagrams.start.empty")}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-8">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t("diagrams.title")}</h1>
          {!!diagrams?.length && <Button onClick={() => setChoosing(true)}>{t("diagrams.start.title")}</Button>}
        </div>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">{t("diagrams.subtitle")}</p>
      </div>
      <ErrorText error={error} />

      {/* With no diagrams yet the gallery is the page; afterwards it opens from "New diagram". */}
      {diagrams?.length === 0 && (
        <section className="space-y-3" aria-labelledby="diagram-start">
          <div>
            <h2 id="diagram-start" className="font-medium">
              {t("diagrams.start.title")}
            </h2>
            <p className="text-sm text-slate-500">{t("diagrams.start.lead")}</p>
          </div>
          {gallery}
        </section>
      )}
      <FormDialog
        open={choosing}
        onClose={() => setChoosing(false)}
        size="xl"
        title={t("diagrams.start.title")}
        intro={t("diagrams.start.lead")}
      >
        {gallery}
      </FormDialog>

      <section className="space-y-3" aria-labelledby="diagram-list">
        <h2 id="diagram-list" className="font-medium">
          {t("diagrams.list.title")}
        </h2>
        {diagrams === null ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : diagrams.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-600">{t("diagrams.list.empty")}</p>
          </Card>
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {diagrams.map((d) => (
              <li
                key={d.id}
                className="flex min-w-0 gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-500 dark:border-slate-700 dark:bg-slate-900"
              >
                <Link href={`/diagrams/${d.id}`} className="hidden shrink-0 sm:block" tabIndex={-1} aria-hidden>
                  <DiagramThumb
                    type={d.type}
                    className="h-16 w-28 rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700"
                  />
                </Link>
                <div className="min-w-0 flex-1">
                  {renaming?.id === d.id ? (
                    <Input
                      autoFocus
                      aria-label={t("diagrams.renameLabel")}
                      maxLength={200}
                      value={renaming.title}
                      onChange={(e) => setRenaming({ id: d.id, title: e.target.value })}
                      onBlur={() => void rename()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        if (e.key === "Escape") setRenaming(null);
                      }}
                    />
                  ) : (
                    <Link href={`/diagrams/${d.id}`} className="block font-medium break-words hover:text-brand-600">
                      {d.title}
                    </Link>
                  )}
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500">
                    <Badge tone="brand">{t(`diagrams.types.${d.type}`)}</Badge>
                    <span>
                      {t("diagrams.nodes", { count: d.nodeCount })} ·{" "}
                      {t("diagrams.updated", { date: date(d.updatedAt) })}
                      {d.createdBy && <> · {t("diagrams.by", { name: d.createdBy })}</>}
                    </span>
                    {d.cost != null && (
                      <span
                        className={`font-semibold tabular-nums ${d.budget != null && d.cost > d.budget ? "text-red-700" : "text-brand-600"}`}
                      >
                        {d.budget != null
                          ? t("diagrams.list.costOf", { cost: money(d.cost), budget: money(d.budget) })
                          : t("diagrams.list.cost", { cost: money(d.cost) })}
                      </span>
                    )}
                  </p>
                  <p
                    className="mt-1 text-xs text-slate-500"
                    title={d.usedIn.map((u) => `${u.courseTitle} → ${u.title}`).join("\n") || undefined}
                  >
                    {t("diagrams.usedIn", { count: d.usedIn.length })}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      className={SMALL}
                      onClick={() => setRenaming({ id: d.id, title: d.title })}
                    >
                      {t("diagrams.rename")}
                    </Button>
                    <Button
                      variant="ghost"
                      className={SMALL}
                      disabled={d.usedIn.length > 0}
                      title={d.usedIn.length ? t("diagrams.inUse") : undefined}
                      onClick={() => void remove(d)}
                    >
                      {t("diagrams.delete")}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

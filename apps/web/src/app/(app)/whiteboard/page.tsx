"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { FormDialog } from "@/components/form-dialog";
import type { WhiteboardSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";

const SMALL = "px-2.5 py-1 text-xs";

/** The organisation's whiteboards: create one, open, rename or delete it. */
export default function WhiteboardsPage() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [boards, setBoards] = useState<WhiteboardSummary[] | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const allowed = can(session?.user, "teach");

  useEffect(() => {
    if (!session || !allowed) return;
    api.whiteboards(session.token).then(
      (r) => setBoards(r.whiteboards),
      (e) => setError(errorText(e)),
    );
  }, [session, allowed, errorText]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const { whiteboard } = await api.createWhiteboard(session.token, { title: title.trim() });
      router.push(`/whiteboard/${whiteboard.id}`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  async function rename() {
    if (!session || !renaming) return;
    const { id, title: next } = renaming;
    setRenaming(null);
    if (!next.trim() || next.trim() === boards?.find((b) => b.id === id)?.title) return;
    try {
      const { whiteboard } = await api.updateWhiteboard(session.token, id, { title: next.trim() });
      setBoards(
        (list) =>
          list?.map((b) => (b.id === id ? { ...b, title: whiteboard.title, updatedAt: whiteboard.updatedAt } : b)) ??
          null,
      );
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function remove(b: WhiteboardSummary) {
    if (!session || !(await askConfirm(t("whiteboard.deleteConfirm", { title: b.title })))) return;
    try {
      await api.deleteWhiteboard(session.token, b.id);
      setBoards((list) => list?.filter((x) => x.id !== b.id) ?? null);
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!session) return null;
  if (!allowed) return <p className="text-sm text-slate-500">{t("whiteboard.onlyTeachers")}</p>;

  return (
    <div className="space-y-6">
      <section className="min-w-0 space-y-4">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{t("whiteboard.title")}</h1>
            <Button onClick={() => setCreating(true)}>{t("whiteboard.create.title")}</Button>
          </div>
          <p className="mt-1 text-sm text-slate-500">{t("whiteboard.subtitle")}</p>
        </div>
        <ErrorText error={error} />
        {boards === null ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : boards.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-600">{t("whiteboard.empty")}</p>
          </Card>
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {boards.map((b) => (
              <li
                key={b.id}
                className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-brand-500"
              >
                {renaming?.id === b.id ? (
                  <Input
                    autoFocus
                    aria-label={t("whiteboard.renameLabel")}
                    maxLength={200}
                    value={renaming.title}
                    onChange={(e) => setRenaming({ id: b.id, title: e.target.value })}
                    onBlur={() => void rename()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <Link href={`/whiteboard/${b.id}`} className="block font-medium break-words hover:text-brand-600">
                    {b.title}
                  </Link>
                )}
                <p className="mt-2 text-xs text-slate-500">
                  {t("whiteboard.elements", { count: b.elementCount })} ·{" "}
                  {t("whiteboard.updated", { date: date(b.updatedAt) })}
                  {b.createdBy && <> · {t("whiteboard.by", { name: b.createdBy })}</>}
                </p>
                <p
                  className="mt-1 text-xs text-slate-500"
                  title={b.usedIn.map((u) => `${u.courseTitle} → ${u.title}`).join("\n") || undefined}
                >
                  {t("whiteboard.usedIn", { count: b.usedIn.length })}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    className={SMALL}
                    onClick={() => setRenaming({ id: b.id, title: b.title })}
                  >
                    {t("whiteboard.rename")}
                  </Button>
                  <Button
                    variant="ghost"
                    className={SMALL}
                    disabled={b.usedIn.length > 0}
                    title={b.usedIn.length ? t("whiteboard.inUse") : undefined}
                    onClick={() => void remove(b)}
                  >
                    {t("whiteboard.delete")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {/* Creating happens in a window (no form beside the list). */}
      <FormDialog open={creating} onClose={() => setCreating(false)} title={t("whiteboard.create.title")}>
        <ErrorText error={error} />
        <form onSubmit={create} className="space-y-3">
          <Field label={t("whiteboard.create.name")}>
            <Input
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("whiteboard.create.placeholder")}
            />
          </Field>
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? t("whiteboard.create.creating") : t("whiteboard.create.submit")}
          </Button>
        </form>
      </FormDialog>
    </div>
  );
}

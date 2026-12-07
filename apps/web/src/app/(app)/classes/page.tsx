"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormDialog } from "@/components/form-dialog";
import { ClassAccessFields } from "@/components/classes/access-fields";
import type { ClassSummary, ClassAccess } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { Steps } from "@/components/steps";
import { ListToolbar, matches } from "@/components/summary-list";

/** From how many classes on the list gets a search. */
const SEARCH_FROM = 8;

export default function ClassesPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [access, setAccess] = useState<{ access: ClassAccess; courseId: string | null }>({
    access: "internal",
    courseId: null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const allowed = can(session?.user, "teach");

  useEffect(() => {
    if (!session || !allowed) return;
    api
      .classes(session.token)
      .then((r) => setClasses(r.classes))
      .catch((e) => setError(errorText(e)));
  }, [session, allowed, errorText]);

  async function create() {
    if (!session) return false;
    setBusy(true);
    setError(null);
    try {
      const { class: created } = await api.createClass(session.token, {
        name: name.trim(),
        description: description.trim(),
        ...access,
      });
      router.push(`/classes/${created.id}`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      return false;
    }
  }

  if (!session) return null;
  if (!allowed) return <p className="text-sm text-slate-500">{t("classes.onlyTeachers")}</p>;

  return (
    <div className="space-y-6">
      <section className="min-w-0 space-y-4">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{t("classes.title")}</h1>
            <Button onClick={() => setCreating(true)}>{t("classes.create.title")}</Button>
          </div>
          <p className="mt-1 text-sm text-slate-500">{t("classes.subtitle")}</p>
        </div>
        <ErrorText error={error} />
        {classes === null ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : classes.length === 0 ? (
          <Card className="space-y-2">
            <h2 className="font-medium">{t("classes.empty.title")}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t("classes.empty.body")}</p>
            <Steps
              steps={[
                { text: t("classes.empty.step1") },
                { text: t("classes.empty.step2") },
                { text: t("classes.empty.step3") },
              ]}
            />
          </Card>
        ) : (
          <>
            {classes.length > SEARCH_FROM && (
              <ListToolbar
                search={query}
                onSearch={setQuery}
                searchLabel={t("classes.search")}
                count={classes.length}
                shown={classes.filter((c) => matches(query, c.name, c.description)).length}
              />
            )}
            <ul className="grid gap-4 sm:grid-cols-2">
              {classes
                .filter((c) => matches(query, c.name, c.description))
                .map((c) => (
                  <li key={c.id} className="min-w-0">
                    <Link
                      href={`/classes/${c.id}`}
                      className="block h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-brand-500 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <h2 className="font-medium break-words">{c.name}</h2>
                      {c.description && (
                        <p className="mt-1 line-clamp-2 text-sm break-words text-slate-500">{c.description}</p>
                      )}
                      <p className="mt-3 text-xs text-slate-500">
                        {t("classes.counts.learners", { count: c.learners })} ·{" "}
                        {t("classes.counts.teachers", { count: c.teachers })} ·{" "}
                        {t("classes.counts.courses", { count: c.courses })}
                      </p>
                    </Link>
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
      {/* Creating happens in a window (no form beside the list). */}
      <FormDialog
        open={creating}
        onClose={() => setCreating(false)}
        title={t("classes.create.title")}
        onSubmit={create}
        submitLabel={busy ? t("classes.create.creating") : t("classes.create.submit")}
        submitDisabled={busy || !name.trim()}
        error={error}
        dirty={!!name.trim() || !!description.trim()}
      >
        <Field label={t("classes.create.name")}>
          <Input
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("classes.create.namePlaceholder")}
          />
        </Field>
        <Field label={t("classes.create.description")}>
          <Textarea
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("classes.create.descriptionPlaceholder")}
          />
        </Field>
        <ClassAccessFields
          token={session.token}
          access={access.access}
          courseId={access.courseId}
          onChange={setAccess}
          disabled={busy}
        />
      </FormDialog>
    </div>
  );
}

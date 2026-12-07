"use client";

import { ClassCommunityLink } from "@/components/community";
import { ClassAccessFields, ClassCreativeRoom } from "@/components/classes/access-fields";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormDialog } from "@/components/form-dialog";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { TabBar, useTab } from "@/components/tabs";
import { ClassLabTasks } from "@/components/lab/class-tasks";

const TABS = ["progress", "members", "courses", "lab"] as const;
import type { ClassAccess, ClassDetail, ClassProgress } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { CoursesCard, MembersCard, Notice, ProgressMatrix, useAction } from "@/components/classes";
import { askConfirm } from "@/components/dialogs";

export default function ClassPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [klass, setKlass] = useState<ClassDetail | null>(null);
  const [progress, setProgress] = useState<ClassProgress | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<{ name: string; description: string; access: ClassAccess; courseId: string | null }>(
    { name: "", description: "", access: "internal", courseId: null },
  );
  const [tab, setTab] = useTab(TABS);
  const { run, busy, error, notice } = useAction();
  const token = session?.token;
  const allowed = can(session?.user, "teach");

  const load = useCallback(() => {
    if (!token || !allowed) return;
    api
      .getClass(token, id)
      .then((r) => setKlass(r.class))
      .catch((e) => setLoadError(errorText(e)));
    api
      .classProgress(token, id)
      .then(setProgress)
      .catch((e) => setLoadError(errorText(e)));
  }, [token, id, allowed, errorText]);
  useEffect(load, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token || !klass) return;
    const ok = await run(async () => {
      await api.updateClass(token, klass.id, {
        name: form.name.trim(),
        description: form.description.trim(),
        access: form.access,
        courseId: form.courseId,
      });
      return t("classes.edit.saved");
    });
    if (ok) {
      setEditing(false);
      load();
    }
  }

  async function remove() {
    if (!token || !klass || !(await askConfirm(t("classes.edit.deleteConfirm", { name: klass.name })))) return;
    const ok = await run(async () => {
      await api.deleteClass(token, klass.id);
    });
    if (ok) router.push("/classes");
  }

  if (!session) return null;
  if (!allowed) return <p className="text-sm text-slate-500">{t("classes.onlyTeachers")}</p>;

  return (
    <div className="min-w-0 space-y-6">
      <Link href="/classes" className="text-sm text-brand-600 hover:underline">
        ← {t("classes.back")}
      </Link>
      <ErrorText error={loadError} />
      {!klass ? (
        !loadError && <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : (
        <>
          <Card className="space-y-4">
            {/* Editing the class happens in a window. */}
            <FormDialog open={editing} onClose={() => setEditing(false)} size="lg" title={t("classes.edit.edit")}>
              <form onSubmit={save} className="space-y-3">
                <Field label={t("classes.create.name")}>
                  <Input
                    required
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </Field>
                <Field label={t("classes.create.description")}>
                  <Textarea
                    rows={3}
                    maxLength={2000}
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  />
                </Field>
                {token && (
                  <ClassAccessFields
                    token={token}
                    access={form.access}
                    courseId={form.courseId}
                    onChange={(v) => setForm((f) => ({ ...f, ...v }))}
                    disabled={busy}
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy || !form.name.trim()}>
                    {t("classes.edit.save")}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                    {t("classes.edit.cancel")}
                  </Button>
                </div>
              </form>
            </FormDialog>
            {
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-2xl font-semibold tracking-tight break-words">{klass.name}</h1>
                  {klass.description && (
                    <p className="mt-1 max-w-2xl text-sm whitespace-pre-line break-words text-slate-600 dark:text-slate-400">
                      {klass.description}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    {t("classes.counts.learners", { count: klass.learners })} ·{" "}
                    {t("classes.counts.teachers", { count: klass.teachers })} ·{" "}
                    {t("classes.counts.courses", { count: klass.courses })}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {t(`classes.access.${klass.access}`)}
                    {klass.courseTitle ? " · " + t("classes.access.follows", { course: klass.courseTitle }) : ""}
                  </p>
                  {token && (
                    <div className="mt-2 flex flex-wrap items-center gap-4">
                      <ClassCommunityLink token={token} classId={klass.id} name={klass.name} />
                      <ClassCreativeRoom token={token} classId={klass.id} spaceId={klass.creativeSpaceId} canOpen />
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setForm({
                        name: klass.name,
                        description: klass.description,
                        access: klass.access,
                        courseId: klass.courseId,
                      });
                      setEditing(true);
                    }}
                  >
                    {t("classes.edit.edit")}
                  </Button>
                  <Button variant="ghost" className="text-red-600! dark:text-red-400!" onClick={remove} disabled={busy}>
                    {t("classes.edit.delete")}
                  </Button>
                </div>
              </div>
            }
            <Notice error={error} notice={notice} />
          </Card>

          <TabBar
            tabs={[
              { id: "progress", label: t("classes.progress.title") },
              { id: "members", label: t("classes.members.title") },
              { id: "courses", label: t("classes.courses.title") },
              { id: "lab", label: t("lab.tasks.title") },
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === "progress" && (
            <Card className="min-w-0 space-y-4">
              <div>
                <h2 className="font-semibold">{t("classes.progress.title")}</h2>
                <p className="mt-0.5 text-sm text-slate-500">{t("classes.progress.subtitle")}</p>
              </div>
              <ProgressMatrix progress={progress} />
            </Card>
          )}
          {tab === "members" && <MembersCard token={session.token} klass={klass} onChange={load} />}
          {tab === "courses" && <CoursesCard token={session.token} klass={klass} onChange={load} />}
          {tab === "lab" && <ClassLabTasks token={session.token} classId={id} />}
        </>
      )}
    </div>
  );
}

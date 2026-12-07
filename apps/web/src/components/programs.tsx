"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { CourseSummary, ProgramProgress, ProgramView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { ProgramBlockFold, type DraftBlock } from "@/components/author/program-block";
import { Folds } from "@/components/fold";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** New programme, for the authors' course list. */
export function NewProgram({ token }: { token: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { program } = await api.programs.create(token, { title: title.trim() });
      router.push(`/author/${program.id}`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  // Shown in the course list's window, which carries the title.
  return (
    <div>
      <p className="text-sm text-slate-500">{t("author.programs.newHint")}</p>
      <form onSubmit={create} className="mt-4 space-y-4">
        <Field label={t("author.programs.title")}>
          <Input required minLength={2} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy} className="w-full">
          {t("author.programs.create")}
        </Button>
      </form>
    </div>
  );
}

/** The programme's blocks, for authors (ADR 0042). */
export function ProgramEditor({ token, programId }: { token: string; programId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [program, setProgram] = useState<ProgramView | null>(null);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [blocks, setBlocks] = useState<DraftBlock[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.programs.get(token, programId).then(
      (r) => {
        setProgram(r.program);
        setBlocks(
          r.program.blocks.map((b) => ({
            title: b.title,
            kind: b.kind,
            minCount: b.minCount,
            locked: b.locked,
            courseIds: b.courses.map((c) => c.id),
          })),
        );
      },
      (e) => setError(errorText(e)),
    );
    api.listCourses(token).then(
      (r) => setCourses(r.courses.filter((c) => c.kind === "course" && c.status !== "archived")),
      () => undefined,
    );
  }, [token, programId, errorText]);
  useEffect(load, [load]);

  const change = (i: number, b: Partial<DraftBlock>) =>
    setBlocks((all) => all.map((x, j) => (j === i ? { ...x, ...b } : x)));
  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api.programs.saveBlocks(token, programId, { blocks: blocks.filter((b) => b.courseIds.length) });
      setProgram(r.program);
      setNotice(t("author.programs.saved"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!program) return <ErrorText error={error} />;
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("author.programs.blocks")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("author.programs.blocksHint")}</p>
      </div>
      <Folds>
        {blocks.map((b, i) => (
          <ProgramBlockFold
            key={i}
            index={i}
            block={b}
            courses={courses}
            onChange={(x) => change(i, x)}
            onRemove={() => setBlocks((all) => all.filter((_, j) => j !== i))}
          />
        ))}
      </Folds>
      {/* Save stays in reach below a long list of blocks. */}
      <div className="sticky bottom-0 -mx-1 flex flex-wrap gap-2 bg-white/95 px-1 py-2 dark:bg-slate-900/95">
        <Button
          variant="secondary"
          onClick={() =>
            setBlocks((all) => [...all, { title: "", kind: "required", minCount: null, locked: false, courseIds: [] }])
          }
        >
          {t("author.programs.addBlock")}
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          {t("author.programs.save")}
        </Button>
      </div>
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

/** A programme as a path of blocks, for learners. */
export function ProgramPath({ token, programId }: { token: string; programId: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [program, setProgram] = useState<ProgramView | null>(null);
  const [progress, setProgress] = useState<ProgramProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api.programs.get(token, programId), api.programs.progress(token, programId)]).then(
      ([p, g]) => {
        setProgram(p.program);
        setProgress(g);
      },
      (e) => setError(errorText(e)),
    );
  }, [token, programId, errorText]);
  if (!program || !progress) return <ErrorText error={error} />;
  return (
    <div className="space-y-4">
      {progress.done && <Badge tone="green">{t("learn.program.done")}</Badge>}
      <ol className="space-y-3">
        {program.blocks.map((b, i) => {
          const g = progress.blocks.find((x) => x.id === b.id);
          return (
            <li key={b.id}>
              <Card className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{b.title || t("author.programs.block", { number: i + 1 })}</span>
                  <Badge>
                    {b.kind === "required"
                      ? t("learn.program.required", { n: g?.needed ?? 0 })
                      : t("learn.program.elective", { n: g?.needed ?? 1, of: b.courses.length })}
                  </Badge>
                  {g?.done ? (
                    <Badge tone="green">{t("learn.program.blockDone")}</Badge>
                  ) : (
                    !g?.open && <Badge tone="amber">{t("learn.program.locked")}</Badge>
                  )}
                </div>
                <ul className="space-y-1 text-sm">
                  {b.courses.map((c) => {
                    const at = g?.courses.find((x) => x.id === c.id)?.completedAt;
                    return (
                      <li key={c.id} className="flex flex-wrap items-center gap-2">
                        {g?.open ? (
                          <Link href={`/courses/${c.id}`} className="text-brand-600 hover:underline">
                            {c.title}
                          </Link>
                        ) : (
                          <span className="text-slate-500">{c.title}</span>
                        )}
                        {at && (
                          <span className="text-xs text-green-700 dark:text-green-400">
                            {t("learn.program.completedOn", { date: date(at) })}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { Fold } from "./fold";
import { buttonClass } from "./ui";

interface Step {
  key: string;
  title: MessageKey;
  hint: MessageKey;
  href: string;
  done: boolean;
  optional?: boolean;
}

const HIDE_KEY = "academy.setupHidden";

/** Checklist for new organisations: what to do first, derived from what already exists. */
export function GettingStarted() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem(HIDE_KEY) === session?.user.tenantId);
    } catch {
      setHidden(false);
    }
  }, [session?.user.tenantId]);

  useEffect(() => {
    if (!session) return;
    const token = session.token;
    const admin = can(session.user, "manageOrg");
    void (async () => {
      const [{ courses }, sessions, people] = await Promise.all([
        api.listCourses(token),
        api.listLiveSessions(token).catch(() => ({ sessions: [] })),
        admin ? api.users(token).catch(() => ({ users: [] })) : Promise.resolve({ users: [] }),
      ]);
      const first = courses[0];
      const details = first
        ? await Promise.all(courses.slice(0, 5).map((c) => api.getCourse(token, c.id).then((r) => r.course)))
        : [];
      const withContent = details.find((c) => c.modules.some((m) => m.learningObjects.length > 0));
      const list: Step[] = [
        {
          key: "course",
          title: "home.setup.createCourse",
          hint: "home.setup.createCourseHint",
          href: "/author",
          done: courses.length > 0,
        },
        {
          key: "content",
          title: "home.setup.addContent",
          hint: "home.setup.addContentHint",
          href: first ? `/author/${first.id}` : "/author",
          done: Boolean(withContent),
        },
        {
          key: "publish",
          title: "home.setup.publish",
          hint: "home.setup.publishHint",
          href: withContent ? `/author/${withContent.id}` : "/author",
          done: courses.some((c) => c.status === "published"),
        },
        ...(admin
          ? [
              {
                key: "invite",
                title: "home.setup.invite",
                hint: "home.setup.inviteHint",
                href: "/admin/people",
                done: people.users.length > 1,
              } as Step,
            ]
          : []),
        {
          key: "live",
          title: "home.setup.live",
          hint: "home.setup.liveHint",
          href: "/live",
          done: sessions.sessions.length > 0,
          optional: true,
        },
      ];
      setSteps(list);
    })().catch(() => setSteps(null));
  }, [session]);

  if (!steps || hidden) return null;
  const required = steps.filter((s) => !s.optional);
  const doneCount = required.filter((s) => s.done).length;
  if (doneCount === required.length) return null;
  const nextKey = steps.find((s) => !s.done)?.key;

  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDE_KEY, session!.user.tenantId);
    } catch {
      /* storage blocked (private mode): not kept */
    }
  };

  // Folded to its progress line once half is done (no waterfall pages).
  return (
    <Fold
      testId="getting-started"
      title={t("home.setup.title")}
      meta={t("home.setup.progress", { done: doneCount, total: required.length })}
      defaultOpen={doneCount * 2 < required.length}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-slate-500">{t("home.setup.subtitle")}</p>
        <button className="text-sm text-slate-500 hover:underline" onClick={hide}>
          {t("home.setup.hide")}
        </button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
        <div
          className="h-full bg-teal-500 transition-all"
          style={{ width: `${(doneCount / required.length) * 100}%` }}
        />
      </div>
      <ol className="space-y-2">
        {steps.map((s) => (
          <li
            key={s.key}
            className={`flex items-center gap-3 rounded-lg p-2 ${s.key === nextKey ? "bg-teal-50 dark:bg-brand-700/10" : ""}`}
          >
            <span
              aria-hidden
              className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${s.done ? "bg-teal-500 text-white" : "border border-slate-300 dark:border-slate-600"}`}
            >
              {s.done ? "✓" : ""}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${s.done ? "text-slate-400 line-through" : ""}`}>{t(s.title)}</p>
              {!s.done && <p className="text-xs text-slate-500">{t(s.hint)}</p>}
            </div>
            {!s.done && (
              <Link
                href={s.href}
                className={buttonClass(s.key === nextKey ? "primary" : "secondary", "shrink-0 px-3 py-1.5")}
              >
                {t("home.setup.go")}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Fold>
  );
}

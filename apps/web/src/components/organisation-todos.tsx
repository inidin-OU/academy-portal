"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { OrganisationTodo, OrganisationTodoKind } from "@academy/contracts";
import { api } from "@/lib/api";
import { adminHref } from "@/lib/admin-parts";
import { followHash } from "./tabs";
import { useI18n } from "@/lib/i18n";

/**
 * Where a to-do is done: reports in their list; whom the organisation serves under Profile → General; its
 * privacy notice and the texts its page lacks under Profile → Legal texts.
 */
export const todoHref = (kind: OrganisationTodoKind) =>
  kind === "content_notices_open"
    ? "/admin/reported-content"
    : `${adminHref("organisation")}#profile/${kind === "audience_unconfirmed" ? "general" : "legal"}`;

/**
 * What the organisation's administrators still have to do (ADR 0312), beside the contracts to
 * accept: its privacy notice, which members' notices link first, the texts its online page lacks, and
 * once a check of whom it serves (ADR 0485). Each goes once it is done.
 */
export function OrganisationTodosNotice({ token, className = "max-w-4xl" }: { token: string; className?: string }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const [todos, setTodos] = useState<OrganisationTodo[]>([]);
  useEffect(() => {
    let live = true;
    api.organisationTodos(token).then(
      (v) => live && setTodos(v.todos),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [token]);
  if (!todos.length) return null;
  return (
    <div className={`space-y-1 ${className}`} data-testid="organisation-todos">
      {todos.map((todo) => (
        <p
          key={todo.kind}
          role="status"
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          {t(`admin.todos.${todo.kind}`)}{" "}
          <Link
            href={todoHref(todo.kind)}
            onClick={(e) => followHash(e, todoHref(todo.kind), pathname)}
            className="font-semibold underline"
          >
            {t(
              todo.kind === "content_notices_open"
                ? "admin.todos.openNotices"
                : todo.kind === "audience_unconfirmed"
                  ? "admin.todos.check"
                  : "admin.todos.open",
            )}
          </Link>
        </p>
      ))}
    </div>
  );
}

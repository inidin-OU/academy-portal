"use client";

/** Contacts: the people one may write to, in groups and by search. */
import { useEffect, useState } from "react";
import { type InboxContacts, type InboxPerson } from "@academy/contracts";
import { ErrorText, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRoleNames } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** One person under Contacts, with a button to write to them. */
export function ContactRow({ p, onWrite }: { p: InboxPerson; onWrite: (p: InboxPerson) => void }) {
  const { t } = useI18n();
  const roleNames = useRoleNames();
  return (
    <li className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800">
      <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
      <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{roleNames(p)}</span>
      <button
        type="button"
        onClick={() => onWrite(p)}
        className="shrink-0 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
        aria-label={t("inbox.contacts.writeTo", { name: p.name })}
      >
        {t("inbox.contacts.write")}
      </button>
    </li>
  );
}

/** A group of contacts under a heading; nothing when it is empty. */
export function ContactGroup({
  title,
  people,
  onWrite,
}: {
  title: string;
  people: InboxPerson[];
  onWrite: (p: InboxPerson) => void;
}) {
  if (!people.length) return null;
  return (
    <section className="space-y-0.5">
      <h3 className="px-2 pt-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{title}</h3>
      <ul>
        {people.map((p) => (
          <ContactRow key={p.id} p={p} onWrite={onWrite} />
        ))}
      </ul>
    </section>
  );
}

/**
 * Contacts: the people one learns and works with (classes, courses, live sessions, team, the
 * administrators), and a search over everyone one may write to (all colleagues, for the
 * organisation's own people).
 */
export function Contacts({ onWrite }: { onWrite: (p: InboxPerson) => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [contacts, setContacts] = useState<InboxContacts | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<InboxPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.inboxContacts(session.token).then(setContacts, (err) => setError(errorText(err)));
  }, [session, errorText]);
  useEffect(() => {
    if (!session || q.trim().length < 2) return setFound(null);
    const timer = setTimeout(
      () =>
        void api.inboxPeople(session.token, q.trim()).then(
          (r) => setFound(r.people),
          () => setFound([]),
        ),
      200,
    );
    return () => clearTimeout(timer);
  }, [session, q]);

  if (!contacts) return <ErrorText error={error} />;
  const none =
    !contacts.classes.length &&
    !contacts.courses.length &&
    !contacts.liveSessions.length &&
    !contacts.admins.length &&
    !(contacts.team && (contacts.team.manager || contacts.team.reports.length || contacts.team.peers.length));
  return (
    <div className="space-y-2">
      <div className="px-1 pt-1">
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t(contacts.searchesColleagues ? "inbox.contacts.searchColleagues" : "inbox.contacts.searchMine")}
          aria-label={t("inbox.contacts.search")}
        />
      </div>
      <div className="max-h-[64vh] space-y-1 overflow-y-auto">
        {found ? (
          found.length ? (
            <ul>
              {found.map((p) => (
                <ContactRow key={p.id} p={p} onWrite={onWrite} />
              ))}
            </ul>
          ) : (
            <p className="p-4 text-sm text-slate-500">{t("inbox.contacts.noResults")}</p>
          )
        ) : none ? (
          <p className="p-4 text-sm text-slate-500">
            {t(contacts.searchesColleagues ? "inbox.contacts.emptyColleagues" : "inbox.contacts.empty")}
          </p>
        ) : (
          <>
            {contacts.classes.map((c) => (
              <div key={c.id}>
                <ContactGroup
                  title={t("inbox.contacts.classTeachers", { name: c.name })}
                  people={c.teachers}
                  onWrite={onWrite}
                />
                <ContactGroup
                  title={t("inbox.contacts.classmates", { name: c.name })}
                  people={c.learners}
                  onWrite={onWrite}
                />
              </div>
            ))}
            {contacts.courses.map((c) => (
              <ContactGroup
                key={c.id}
                title={t("inbox.contacts.course", { title: c.title })}
                people={c.trainers}
                onWrite={onWrite}
              />
            ))}
            {contacts.liveSessions.map((s) => (
              <ContactGroup
                key={s.id}
                title={t("inbox.contacts.live", { title: s.title })}
                people={s.hosts}
                onWrite={onWrite}
              />
            ))}
            {contacts.team && (
              <>
                <ContactGroup
                  title={t("inbox.contacts.manager")}
                  people={contacts.team.manager ? [contacts.team.manager] : []}
                  onWrite={onWrite}
                />
                <ContactGroup title={t("inbox.contacts.reports")} people={contacts.team.reports} onWrite={onWrite} />
                <ContactGroup title={t("inbox.contacts.peers")} people={contacts.team.peers} onWrite={onWrite} />
              </>
            )}
            <ContactGroup title={t("inbox.contacts.admins")} people={contacts.admins} onWrite={onWrite} />
          </>
        )}
      </div>
    </div>
  );
}

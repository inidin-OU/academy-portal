"use client";

/** The people of the organisation: list, invite, import, roles, export and deletion. */
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ListToolbar, matches, SummaryList, SummaryRow } from "@/components/summary-list";
import { Badge, Button, Card, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useRoleNames } from "@/lib/roles";
import { roles as allRoles, type PersonSource, personSources, type PersonView, type Role } from "@academy/contracts";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../avatar";
import { BulkImport, type StatusFilter } from "./bulk-import";
import { PanelHeader, useFeedback } from "./common";
import { InviteDialog } from "./invite";
import { PersonDialog, PersonRightsBadge, SourceBadge, type User } from "./person";

export function UsersPanel({ token, me }: { token: string; me: User }) {
  const { t, relative } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [users, setUsers] = useState<PersonView[] | null>(null);
  const invite = useDialog();
  const importing = useDialog();
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [source, setSource] = useState<PersonSource | "">("");
  const roleNames = useRoleNames();
  const load = useCallback(() => {
    void quiet(async () => setUsers((await api.users(token)).users));
  }, [token, quiet]);
  useEffect(load, [load]);
  const act = (fn: () => Promise<string>) =>
    run(async () => {
      const msg = await fn();
      load();
      return msg;
    });

  // Learners from the catalog are under Learners (ADR 0023).
  const staff = users?.filter((u) => u.status !== "erased" && !u.external) ?? [];
  const shown = staff.filter(
    (u) =>
      (!role || u.roles.includes(role)) &&
      (!status || u.status === status) &&
      (!source || u.source === source) &&
      matches(search, u.name, u.email),
  );
  const sources = personSources.filter((s) => staff.some((u) => u.source === s));
  const person = open ? staff.find((u) => u.id === open) : undefined;

  return (
    <Card className="space-y-4">
      <PanelHeader
        title={t("admin.people.title")}
        subtitle={t("admin.people.subtitle")}
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => invite.show()}>{t("admin.people.invite")}</Button>
            <Button variant="secondary" onClick={() => importing.show()}>
              {t("admin.import.open")}
            </Button>
          </div>
        }
      />
      {view}
      {users && staff.length > 0 && (
        <ListToolbar
          search={search}
          onSearch={setSearch}
          searchLabel={t("admin.people.searchLabel")}
          count={staff.length}
          shown={shown.length}
          filters={
            <>
              <Select
                value={role}
                onChange={(e) => setRole(e.target.value as Role | "")}
                aria-label={t("admin.people.roles")}
                className="!w-auto"
              >
                <option value="">{t("admin.people.filters.allRoles")}</option>
                {allRoles.map((r) => (
                  <option key={r} value={r}>
                    {t(`common.roles.${r}`)}
                  </option>
                ))}
              </Select>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as StatusFilter)}
                aria-label={t("admin.people.colStatus")}
                className="!w-auto"
              >
                <option value="">{t("admin.people.filters.allStatuses")}</option>
                {(["active", "invited", "suspended"] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`admin.people.status.${s}`)}
                  </option>
                ))}
              </Select>
              {sources.length > 1 && (
                <Select
                  value={source}
                  onChange={(e) => setSource(e.target.value as PersonSource | "")}
                  aria-label={t("admin.people.filters.source")}
                  className="!w-auto"
                >
                  <option value="">{t("admin.people.filters.allSources")}</option>
                  {sources.map((s) => (
                    <option key={s} value={s}>
                      {t(`admin.people.sources.${s}`)}
                    </option>
                  ))}
                </Select>
              )}
            </>
          }
        />
      )}
      {users && (
        <SummaryList
          empty={staff.length === 0 ? t("admin.people.empty") : t("admin.people.noMatch")}
          label={t("admin.people.title")}
        >
          {shown.map((u) => (
            <SummaryRow
              key={u.id}
              testId={`user-${u.email}`}
              leading={<Avatar name={u.name} url={u.avatarUrl} size="sm" />}
              title={
                <>
                  {u.name}
                  {u.id === me.id && (
                    <span className="ml-1 text-xs font-normal text-slate-500">({t("admin.people.you")})</span>
                  )}
                </>
              }
              meta={`${u.email} · ${u.lastSignInAt ? t("admin.people.lastSeen", { when: relative(u.lastSignInAt) }) : t("admin.people.neverSignedIn")}`}
              aside={
                <>
                  <span className="hidden text-sm text-slate-600 sm:inline dark:text-slate-300">{roleNames(u)}</span>
                  {u.status !== "active" && <Badge tone="amber">{t(`admin.people.status.${u.status}`)}</Badge>}
                  {u.source !== "local" && <SourceBadge person={u} />}
                  <PersonRightsBadge person={u} />
                </>
              }
              onOpen={() => setOpen(u.id)}
              openLabel={t("admin.people.manageOf", { name: u.name })}
              actions={
                u.status === "invited" ? (
                  <Button
                    variant="ghost"
                    className="px-2 py-1"
                    onClick={() =>
                      act(
                        async () => (
                          await api.resendInvitation(token, u.id),
                          t("admin.people.resent", { email: u.email })
                        ),
                      )
                    }
                  >
                    {t("admin.people.resend")}
                  </Button>
                ) : undefined
              }
            />
          ))}
        </SummaryList>
      )}

      {/* Built afresh on each opening, so it starts empty and in the person's language. */}
      {invite.open && (
        <InviteDialog
          {...invite.props}
          me={me}
          token={token}
          onDone={(msg) => {
            void run(async () => msg);
            load();
          }}
        />
      )}
      <FormDialog
        {...importing.props}
        size="xl"
        title={t("admin.import.title")}
        intro={t("admin.import.intro")}
        testId="bulk-import"
      >
        <BulkImport token={token} onDone={load} />
      </FormDialog>
      {person && (
        <PersonDialog
          key={person.id}
          token={token}
          person={person}
          me={me}
          onChanged={load}
          onErased={(msg) => {
            setOpen(null);
            void run(async () => msg);
            load();
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </Card>
  );
}

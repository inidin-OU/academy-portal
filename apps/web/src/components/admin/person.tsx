"use client";

/** A person in the administration: their roles, where they come from, their dialog and their rights. */
import { askConfirm, askText } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { useIdentityFields } from "@/components/identity-fields";
import { RestrictionReview } from "@/components/restriction-review";
import { PillTabs } from "@/components/tabs";
import { Badge, Button, Field, Input } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  roles as allRoles,
  type AuthResponse,
  can,
  mayChangeRoles,
  type PersonView,
  privilegedRoles,
  type Role,
} from "@academy/contracts";
import Link from "next/link";
import { useState, type Dispatch, type SetStateAction } from "react";
import { AgeBadge, PersonAge } from "../age";
import { NewPasswordInput, passwordAcceptable } from "../auth-card";
import { useFeedback } from "./common";

export type User = AuthResponse["user"];
/**
 * Checkboxes for a person's roles in the organisation; at least one stays ticked. Global
 * administrator, accounting and HR only for a global administrator (`privileged`); someone holding
 * one of them is shown, but can't be changed by anyone else (ADR 0135).
 */
export function RolePicker({
  value,
  onChange,
  privileged = false,
}: {
  value: Role[];
  onChange: (roles: Role[]) => void;
  privileged?: boolean;
}) {
  const { t } = useI18n();
  const locked = !privileged && value.some((r) => privilegedRoles.includes(r));
  const shown = privileged || locked ? allRoles : allRoles.filter((r) => !privilegedRoles.includes(r));
  const toggle = (r: Role) =>
    onChange(value.includes(r) ? value.filter((x) => x !== r) : allRoles.filter((x) => x === r || value.includes(x)));
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid="role-picker">
      {locked && <p className="text-xs text-slate-500 sm:col-span-2">{t("admin.people.rolesLocked")}</p>}
      {shown.map((r) => (
        <label key={r} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-brand-600"
            checked={value.includes(r)}
            disabled={locked || (value.length === 1 && value.includes(r))}
            onChange={() => toggle(r)}
          />
          <span>
            {t(`common.roles.${r}`)}
            <span className="block text-xs text-slate-500">{t(`admin.people.roleHints.${r}`)}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Where a person comes from: created here, or by the company's sign-in or directory. */
export function SourceBadge({ person }: { person: PersonView }) {
  const { t } = useI18n();
  return (
    <span title={person.sourceName ?? undefined}>
      <Badge tone={person.source === "local" ? "slate" : "brand"}>{t(`admin.people.sources.${person.source}`)}</Badge>
    </span>
  );
}

type PersonTab = "overview" | "details" | "password" | "roles" | "data";

/** What the person dialog's tabs read and do. */
interface PersonDialogState {
  token: string;
  person: PersonView;
  me: User;
  onChanged: () => void;
  onErased: (msg: string) => void;
  run: ReturnType<typeof useFeedback>["run"];
  firstName: string;
  setFirstName: (v: string) => void;
  identity: ReturnType<typeof useIdentityFields>;
  lastName: string;
  setLastName: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  roles: Role[];
  setRoles: (v: Role[]) => void;
  settingPassword: boolean;
  setSettingPassword: Dispatch<SetStateAction<boolean>>;
  password: string;
  setPassword: (v: string) => void;
  self: boolean;
  editable: boolean;
  source: string;
  profileChanged: boolean;
  rolesChanged: boolean;
  act: (fn: () => Promise<string>) => ReturnType<ReturnType<typeof useFeedback>["run"]>;
}

/** The person's overview: restriction to review, badges, where they come from, their age. */
function PersonOverview({ s }: { s: PersonDialogState }) {
  const { t } = useI18n();
  const { token, person, onChanged, self, source } = s;
  return (
    <div className="space-y-4">
      {/* The person's restriction, which the organisation reviews as the controller (ADR 0297). */}
      {person.rights?.restrictionRequested && <RestrictionReview token={token} personId={person.id} />}
      <div className="flex flex-wrap gap-1">
        <SourceBadge person={person} />
        {!person.external && <AgeBadge person={person} />}
        <PersonRightsBadge person={person} />
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {person.external
          ? t("admin.people.sourceHint.external")
          : person.source === "local"
            ? t("admin.people.sourceHint.local")
            : person.source === "scim"
              ? t("admin.people.sourceHint.scim")
              : t("admin.people.sourceHint.company", { source, name: person.sourceName ?? source })}
      </p>
      {self && (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {t("admin.people.ownHint")}{" "}
          <Link href="/account" className="font-medium text-brand-600 underline">
            {t("admin.people.ownLink")}
          </Link>
        </p>
      )}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("age.people.age")}</h3>
        <PersonAge token={token} person={person} onSaved={onChanged} />
      </section>
    </div>
  );
}

/** The person's name and email address, editable for a local person. */
function PersonDetails({ s }: { s: PersonDialogState }) {
  const { t } = useI18n();
  const {
    token,
    person,
    firstName,
    setFirstName,
    identity,
    lastName,
    setLastName,
    email,
    setEmail,
    editable,
    profileChanged,
    act,
  } = s;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const changedEmail = email.trim().toLowerCase() !== person.email;
        void act(async () => {
          const { user } = await api.updatePerson(token, person.id, {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            ...(changedEmail ? { email: email.trim() } : {}),
          });
          return t("admin.people.profileSaved", { name: user.name });
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("admin.people.firstName")} hint={identity.hint("firstName")}>
          <Input
            required
            maxLength={60}
            value={firstName}
            disabled={!editable || identity.managed("firstName")}
            onChange={(e) => setFirstName(e.target.value)}
          />
        </Field>
        <Field label={t("admin.people.lastName")} hint={identity.hint("lastName")}>
          <Input
            maxLength={60}
            value={lastName}
            disabled={!editable || identity.managed("lastName")}
            onChange={(e) => setLastName(e.target.value)}
          />
        </Field>
      </div>
      <Field
        label={t("admin.people.email")}
        hint={identity.hint("email") ?? (editable ? t("admin.people.emailHint") : undefined)}
      >
        <Input
          type="email"
          required
          value={email}
          disabled={!editable || identity.managed("email")}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      {editable && (
        <Button type="submit" disabled={!profileChanged || !firstName.trim()}>
          {t("admin.people.saveDetails")}
        </Button>
      )}
    </form>
  );
}

/** A local person's password: send a reset, or set a start password for someone who never signed in. */
function PersonPassword({ s }: { s: PersonDialogState }) {
  const { t } = useI18n();
  const { token, person, settingPassword, setSettingPassword, password, setPassword, act } = s;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {person.passwordChangeRequired
          ? t("admin.people.password.pending")
          : person.hasPassword
            ? t("admin.people.password.has")
            : t("admin.people.password.none")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() =>
            act(
              async () => (
                await api.sendPasswordReset(token, person.id),
                t("admin.people.password.resetSent", { email: person.email })
              ),
            )
          }
        >
          {t("admin.people.password.sendReset")}
        </Button>
        {/* A start password only for someone who never signed in. */}
        {!person.lastSignInAt && (
          <Button variant="ghost" aria-expanded={settingPassword} onClick={() => setSettingPassword((v) => !v)}>
            {t("admin.people.password.setStart")}
          </Button>
        )}
      </div>
      {settingPassword && (
        <form
          className="space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await api.setPersonPassword(token, person.id, password);
              setPassword("");
              setSettingPassword(false);
              return t("admin.people.password.setDone", { name: person.name });
            });
          }}
        >
          <p className="text-sm text-slate-600 dark:text-slate-400">{t("admin.people.password.setHint")}</p>
          <Field label={t("admin.people.password.new")}>
            <NewPasswordInput required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" disabled={!passwordAcceptable(password)}>
            {t("admin.people.password.set")}
          </Button>
        </form>
      )}
    </div>
  );
}

/** The person's roles. */
function PersonRoles({ s }: { s: PersonDialogState }) {
  const { t } = useI18n();
  const { token, person, me, roles, setRoles, rolesChanged, act } = s;
  return (
    <div className="space-y-3">
      <RolePicker value={roles} onChange={setRoles} privileged={can(me, "grantRoles")} />
      <Button
        disabled={!rolesChanged}
        onClick={() =>
          act(async () => {
            await api.changeRole(token, person.id, roles);
            return t("admin.people.roleChanged", {
              name: person.name,
              role: roles.map((r) => t(`common.roles.${r}`)).join(", "),
            });
          })
        }
      >
        {t("admin.people.saveRoles")}
      </Button>
    </div>
  );
}

/** The person's data: export, suspend or resume, erase. */
function PersonData({ s }: { s: PersonDialogState }) {
  const { t } = useI18n();
  const { token, person, onChanged, onErased, run, self, editable, act } = s;
  return (
    <div className="flex flex-wrap gap-2">
      {/* No "learning progress" here: administrators see nothing of what people learn. */}
      <Button
        variant="secondary"
        onClick={() =>
          act(async () => {
            saveBlob(await api.exportUser(token, person.id), `academy-export-${person.id.slice(0, 8)}.json`);
            return t("admin.people.exported", { name: person.name });
          })
        }
      >
        {t("admin.people.export")}
      </Button>
      {editable && (
        <Button
          variant="secondary"
          onClick={async () => {
            const suspended = person.status === "suspended";
            if (suspended) {
              if (!(await askConfirm(t("admin.people.unsuspendConfirm", { name: person.name })))) return;
            } else {
              const reason = await askText(t("admin.people.suspendReason", { name: person.name }));
              if (reason === null) return;
              await run(async () => {
                await api.setUserSuspended(token, person.id, true, reason.trim() || undefined);
                onChanged();
                return t("admin.people.suspended", { name: person.name });
              });
              return;
            }
            await run(async () => {
              await api.setUserSuspended(token, person.id, false);
              onChanged();
              return t("admin.people.unsuspended", { name: person.name });
            });
          }}
        >
          {person.status === "suspended" ? t("admin.people.unsuspend") : t("admin.people.suspend")}
        </Button>
      )}
      {!self && (
        <Button
          variant="ghost"
          className="text-red-600! dark:text-red-400!"
          onClick={async () => {
            if (!(await askConfirm(t("admin.people.eraseConfirm", { name: person.name })))) return;
            await run(async () => {
              const { erasure } = await api.eraseUser(token, person.id);
              const count = Object.values(erasure.deleted).reduce((a, b) => a + b, 0);
              onErased(t("admin.people.erased", { name: person.name, count }));
            });
          }}
        >
          {t("admin.people.erase")}
        </Button>
      )}
    </div>
  );
}

/**
 * One person, opened from the list in a window of its own (no forms unfolding in the
 * list): where they come from and their age, name and email, password, roles, and their data. People
 * from the company's sign-in or directory are read-only here (their company changes them); email and
 * password of a sign-in also used elsewhere stay with the person.
 */
export function PersonDialog({
  token,
  person,
  me,
  onChanged,
  onErased,
  onClose,
}: {
  token: string;
  person: PersonView;
  me: User;
  onChanged: () => void;
  onErased: (msg: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [firstName, setFirstName] = useState(person.firstName);
  const identity = useIdentityFields(person.identityManagement);
  const [lastName, setLastName] = useState(person.lastName);
  const [email, setEmail] = useState(person.email);
  const [roles, setRoles] = useState<Role[]>(person.roles);
  const [settingPassword, setSettingPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [tab, setTab] = useState<PersonTab>("overview");
  const self = person.id === me.id;
  const local = person.source === "local";
  // Learners from the public catalog keep their platform account; the organisation only sees them.
  // Global administrators, accounting and HR are changed by a global administrator only.
  const editable = local && !self && !person.external && mayChangeRoles(me, person.roles, person.roles);
  const source = t(`admin.people.sources.${person.source}`);
  const profileChanged =
    firstName.trim() !== person.firstName ||
    lastName.trim() !== person.lastName ||
    email.trim().toLowerCase() !== person.email;
  const rolesChanged = roles.join() !== person.roles.join();
  const tabs: PersonTab[] = editable
    ? ["overview", "details", "password", "roles", "data"]
    : ["overview", "details", "roles", "data"];
  const act = (fn: () => Promise<string>) =>
    run(async () => {
      const msg = await fn();
      onChanged();
      return msg;
    });

  const s: PersonDialogState = {
    token,
    person,
    me,
    onChanged,
    onErased,
    run,
    firstName,
    setFirstName,
    identity,
    lastName,
    setLastName,
    email,
    setEmail,
    roles,
    setRoles,
    settingPassword,
    setSettingPassword,
    password,
    setPassword,
    self,
    editable,
    source,
    profileChanged,
    rolesChanged,
    act,
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={person.name}
      intro={`${person.email} · ${t(`admin.people.status.${person.status}`)} · ${source}`}
      dirty={profileChanged || rolesChanged || !!password}
      testId={`person-${person.email}`}
    >
      <PillTabs
        tabs={tabs.map((id) => ({ id, label: t(`admin.people.tabs.${id}`) }))}
        value={tab}
        onChange={setTab}
        label={t("admin.people.manageOf", { name: person.name })}
      />
      {view}

      {tab === "overview" && <PersonOverview s={s} />}

      {tab === "details" && <PersonDetails s={s} />}

      {tab === "password" && editable && <PersonPassword s={s} />}

      {tab === "roles" && <PersonRoles s={s} />}

      {tab === "data" && <PersonData s={s} />}
    </FormDialog>
  );
}

/** The person's own rights (ADR 0293): shown; the organisation reviews a restriction in the person's window (ADR 0297). */
export function PersonRightsBadge({ person }: { person: PersonView }) {
  const { t } = useI18n();
  if (person.rights?.restricted || person.rights?.restrictionRequested)
    return (
      <span title={t("admin.people.rights.restrictedHint")}>
        <Badge tone="amber">{t("admin.people.rights.restricted")}</Badge>
      </span>
    );
  if (person.rights?.profilingObjected)
    return (
      <span title={t("admin.people.rights.objectedHint")}>
        <Badge tone="slate">{t("admin.people.rights.objected")}</Badge>
      </span>
    );
  return null;
}

/** Success message + error, shared by the panels. */

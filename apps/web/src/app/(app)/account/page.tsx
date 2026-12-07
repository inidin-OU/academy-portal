"use client";
/**
 * The signed-in person's own account: profile, notifications, voice, security, devices, assistants, data and
 * contracts, one part at a time. The windows, the profile and security parts and the redirect handling live in
 * `_parts/`.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { type AccountInfo, type AuthMethods, type PublicProfileSettings } from "@academy/contracts";
import { squareImage } from "@/lib/square-image";
import { Notice } from "@/components/auth-card";
import { LanguageAndTimeZone } from "@/components/time-zone-picker";
import { DeliveryCard } from "@/components/slack";
import { CalendarCard } from "@/components/calendar";
import { NotificationMailCard } from "@/components/notifications";
import { MyVoiceCard } from "@/components/my-voice";
import { DictationCard } from "@/components/dictation";
import { AgentsTab } from "@/components/agents/agents-tab";
import { PairedDevices } from "@/components/devices";
import { Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRoleNames } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { SideNav, useTab } from "@/components/tabs";
import { useIdentityFields } from "@/components/identity-fields";
import { MyContracts } from "@/components/contracts";
import { ROWS } from "@/components/account/setting-row";
import { LearningRow } from "@/components/account/learning-row";
import { AccountData } from "@/components/account/data-part";
import { NameDialog, TrainerDialog } from "./_parts/profile-dialogs";
import { applyArrival } from "./_parts/arrival";
import { profileElement } from "./_parts/profile-part";
import { Section } from "./_parts/section";
import { passwordDialog, securityElement } from "./_parts/security-part";
import { TABS, visibleTabs } from "./_parts/tabs";

type AccountDialog = "name" | "trainer" | "password";

export default function AccountPage() {
  const { session, signIn, signOut } = useAuth();
  const { t, maybe } = useI18n();
  const roleNames = useRoleNames();
  const errorText = useErrorText();
  const router = useRouter();
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const identity = useIdentityFields(account?.identityManagement);
  const [methods, setMethods] = useState<AuthMethods | null>(null);
  const [names, setNames] = useState({ first: "", last: "" });
  const [pw, setPw] = useState({ current: "", next: "" });
  const [trainer, setTrainer] = useState({ listed: false, headline: "", bio: "" });
  const photoInput = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useTab(TABS);
  const [dialog, setDialog] = useState<AccountDialog | null>(null);
  const token = session?.token;

  const load = useCallback(() => {
    if (!token) return;
    api.account(token).then(
      (a) => {
        setAccount(a);
        setNames({ first: a.profile.firstName, last: a.profile.lastName });
        setTrainer({ listed: a.publicProfile.listed, headline: a.publicProfile.headline, bio: a.publicProfile.bio });
      },
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);
  useEffect(() => {
    api.authMethods().then(setMethods, () => {});
    applyArrival({ t, maybe, setTab, setError, setNotice, setDialog });
  }, [t, maybe, setTab]);

  if (!session || !account) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const { tabs, shown } = visibleTabs(account.organisation, session.kind, tab);
  const open = (d: AccountDialog) => (setError(null), setNotice(null), setDialog(d));
  // The learner profile for the AI companion; a platform account's profile tab has only this row.
  const learningRow = <LearningRow token={session.token} account={account} onSaved={setAccount} />;
  const close = () => (setDialog(null), setError(null));

  async function act(key: string, fn: () => Promise<string | void>): Promise<boolean> {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  /** For a window: false keeps it open with the error shown in it. */
  const inDialog = (ok: Promise<boolean>) => ok.then((done) => (done ? setDialog(null) : false));

  const saveName = () =>
    inDialog(
      act("name", async () => {
        const a = await api.updateMe(session.token, {
          ...(!identity.managed("firstName") ? { firstName: names.first.trim() } : {}),
          ...(!identity.managed("lastName") ? { lastName: names.last.trim() } : {}),
        });
        setAccount(a);
        signIn({ ...session, user: { ...session.user, name: a.user.name } });
        return t("account.saved");
      }),
    );
  /** Keeps the account and the photo in the navigation in step with the server. */
  const applyPublic = (p: PublicProfileSettings) => {
    setAccount({ ...account, publicProfile: p, user: { ...account.user, avatarUrl: p.avatarUrl } });
    if (p.avatarUrl !== (session.user.avatarUrl ?? null))
      signIn({ ...session, user: { ...session.user, avatarUrl: p.avatarUrl } });
  };
  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    void act("photo", async () => {
      applyPublic((await api.uploadAvatar(session.token, await squareImage(file))).publicProfile);
      return t("account.photo.saved");
    });
  };
  const saveTrainer = () =>
    inDialog(
      act("trainer", async () => {
        applyPublic(
          (
            await api.updatePublicProfile(session.token, {
              listed: trainer.listed,
              headline: trainer.headline.trim(),
              bio: trainer.bio.trim(),
            })
          ).publicProfile,
        );
        return t("account.saved");
      }),
    );
  const pub = account.publicProfile;
  const savePassword = () =>
    inDialog(
      act("password", async () => {
        const fresh = await api.changePassword(session.token, pw.next, account.hasPassword ? pw.current : undefined);
        signIn(fresh);
        setPw({ current: "", next: "" });
        load();
        return t("account.passwordChanged");
      }),
    );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("account.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("account.subtitle")}</p>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {!dialog && <ErrorText error={error} />}

      {/* One part at a time, listed on the side; the ids stay, links and help point at them. */}
      <SideNav
        items={tabs.map((id) => ({ id, label: t(`account.tabs.${id}`) }))}
        value={shown}
        onChange={setTab}
        label={t("account.title")}
      >
        <div className="space-y-6">
          {shown === "profile" && !account.organisation && <Card className={ROWS}>{learningRow}</Card>}
          {shown === "profile" &&
            account.organisation &&
            profileElement({
              t,
              token: session.token,
              account,
              identity,
              roleNames,
              learningRow,
              photoInput,
              busy,
              open,
              setTab,
              act,
              applyPublic,
              pickPhoto,
            })}

          {shown === "notifications" && (
            <div className="space-y-6">
              <NotificationMailCard token={session.token} />
              <DeliveryCard token={session.token} />
              <CalendarCard token={session.token} />
            </div>
          )}

          {shown === "voice" && (
            <div className="space-y-6">
              <Section title={t("account.language")} hint={t("account.languageHint")}>
                <LanguageAndTimeZone token={session.token} zones={account.timeZone} onSaved={load} />
              </Section>
              <MyVoiceCard token={session.token} />
              <DictationCard />
            </div>
          )}

          {shown === "security" &&
            securityElement({ t, token: session.token, account, methods, load, open, act, signOut, router })}

          {shown === "data" && (
            <AccountData token={session.token} account={account} name={session.user.name} email={session.user.email} />
          )}

          {shown === "contracts" && <MyContracts />}

          {shown === "devices" && <PairedDevices token={session.token} />}

          {shown === "assistants" && <AgentsTab token={session.token} account={account} />}
        </div>
      </SideNav>

      {/* Changing the name, the trainer profile or the password happens in a window (the learning profile in its row's). */}
      <NameDialog
        account={account}
        identity={identity}
        names={names}
        setNames={setNames}
        open={dialog === "name"}
        close={close}
        saveName={saveName}
        error={error}
      />
      {pub.canList && (
        <TrainerDialog
          account={account}
          trainer={trainer}
          setTrainer={setTrainer}
          open={dialog === "trainer"}
          close={close}
          saveTrainer={saveTrainer}
          error={error}
        />
      )}
      {passwordDialog({
        t,
        hasPassword: account.hasPassword,
        open: dialog === "password",
        close,
        save: savePassword,
        pw,
        setPw,
        error,
      })}
    </div>
  );
}

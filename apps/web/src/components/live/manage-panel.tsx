"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { LiveSession, LiveSessionManagement, UpdateLiveSessionRequest } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useInternalAudience } from "@/lib/organisation-audience";
import { Button, ErrorText } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { PillTabs } from "@/components/tabs";
import { MaterialsEditor } from "@/components/live-materials";
import { SessionFields, priceCents, sessionBody, sessionForm, type SessionFormValue } from "@/components/live-events";
import { InviteLink, RegistrationList, inviteLinkOf } from "./invite";

type Part = "invite" | "registrations" | "planning";

/**
 * The planning form: the session's fields and Save, with "Saved." beside it. Its values live in the
 * panel, so switching to another part and back keeps what was typed.
 */
function PlanningForm({
  token,
  session,
  form,
  setForm,
  selfId,
  canPrice: mayPrice,
  onError,
}: {
  token: string;
  session: LiveSession;
  form: SessionFormValue;
  setForm: (v: SessionFormValue) => void;
  selfId: string;
  canPrice: boolean;
  onError: (message: string | null) => void;
}) {
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const [saved, setSaved] = useState(false);
  // No prices for an internal organisation (ADR 0485): none sent, none asked for.
  const internal = useInternalAudience();
  const canPrice = mayPrice && !internal;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    onError(null);
    setSaved(false);
    const cents = priceCents(form.price);
    if (canPrice && cents !== null && !(cents >= 50)) return onError(t("live.schedule.priceTooLow"));
    try {
      const body: UpdateLiveSessionRequest = { ...sessionBody(form, canPrice, zone), courseId: form.courseId || null };
      if (session.status !== "scheduled") {
        delete body.scheduledStart;
        delete body.resourceIds;
      }
      await api.updateLiveSession(token, session.id, body);
      setSaved(true);
    } catch (err) {
      onError(errorText(err));
    }
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <SessionFields
        token={token}
        value={form}
        onChange={setForm}
        selfId={selfId}
        canPrice={canPrice}
        scheduleLocked={session.status !== "scheduled"}
      />
      <div className="flex items-center gap-3">
        <Button type="submit">{t("live.manage.save")}</Button>
        {saved && (
          <span role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
            {t("live.manage.saved")}
          </span>
        )}
      </div>
    </form>
  );
}

/**
 * For the host and admins, in the room: one part at a time (no waterfall) — the invite
 * link to copy, who registered, and the planning (prepared material, then title, time, duration,
 * visibility, places, course, co-presenters) to change.
 */
export function ManagePanel({
  token,
  session,
  selfId,
  canPrice,
  onClose,
  embedded = false,
}: {
  token: string;
  session: LiveSession;
  selfId: string;
  canPrice: boolean;
  onClose: () => void;
  /** Inside the room's overlay, which has its own heading and close button. */
  embedded?: boolean;
}) {
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const [info, setInfo] = useState<LiveSessionManagement | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [form, setForm] = useState<SessionFormValue | null>(null);
  const [part, setPart] = useState<Part>("invite");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.manageLiveSession(token, session.id).then(
      (m) => {
        setInfo(m);
        setForm(
          sessionForm(
            session,
            m.presenters.map((p) => p.userId),
            zone,
          ),
        );
      },
      (e) => setError(errorText(e)),
    );
    void api.account(token).then(
      (a) => setSlug(a.organisation?.slug ?? null),
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the session prop is replaced with each room update and its own changes come back through the room, so this loads once per token and session id
  }, [token, session.id, errorText]);

  const renew = async () => {
    if (!(await askConfirm(t("live.manage.renewConfirm")))) return;
    try {
      const { inviteCode } = await api.renewInviteCode(token, session.id);
      setInfo((i) => i && { ...i, inviteCode });
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div
      className={
        embedded
          ? "space-y-4"
          : "space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      }
    >
      {!embedded && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">{t("live.manage.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            ✕
          </button>
        </div>
      )}
      <PillTabs
        tabs={[
          { id: "invite" as const, label: t("live.manage.inviteLink") },
          {
            id: "registrations" as const,
            label: t("live.manage.registrationsTab"),
            count: info?.registrations.length ?? 0,
          },
          { id: "planning" as const, label: t("live.manage.planning") },
        ]}
        value={part}
        onChange={setPart}
        label={t("live.manage.title")}
      />
      <ErrorText error={error} />
      {part === "invite" && (
        <InviteLink link={inviteLinkOf(slug, session.id, info?.inviteCode)} onRenew={() => void renew()} />
      )}
      {part === "registrations" && info && (
        <RegistrationList registrations={info.registrations} capacity={session.capacity} />
      )}
      {part === "planning" && (
        <div className="space-y-4">
          {session.status !== "ended" && (
            <Fold title={t("live.materials.title")} meta={t("live.manage.materialsMeta")}>
              <MaterialsEditor token={token} sessionId={session.id} courseId={session.courseId} />
            </Fold>
          )}
          {form && (
            <PlanningForm
              token={token}
              session={session}
              form={form}
              setForm={setForm}
              selfId={selfId}
              canPrice={canPrice}
              onError={setError}
            />
          )}
        </div>
      )}
    </div>
  );
}

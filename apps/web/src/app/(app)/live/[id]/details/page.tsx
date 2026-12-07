"use client";

// A live session's details page: its head, and its parts (about, materials, dates, registrations, waitlist) as tabs.
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { LiveMaterial, LiveSession, LiveSessionManagement } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n, type I18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { VisibilityBadge } from "@/components/live-events";
import { WaitlistPanel, ManageWaitlist } from "@/components/live-logistics";
import { Badge, Button, ErrorText, buttonClass } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { TabBar, useTab } from "@/components/tabs";
import { SessionAttendanceRow } from "@/components/live/details-attendance";
import { SeriesDates, SessionAbout, SessionMaterials } from "@/components/live/details-parts";
import { RegistrationList, ShareInvite, inviteLinkOf } from "@/components/live/invite";

/** The page's parts (#about, #materials, #dates, #registrations, #waitlist); each shows only where it applies. */
const PARTS = ["about", "materials", "dates", "registrations", "waitlist"] as const;

/** What decides which tabs show: the session, whether one teaches or leads it, and what was loaded. */
interface TabsFor {
  session: LiveSession;
  trainer: boolean;
  materials: LiveMaterial[] | null;
  dates: LiveSession[];
  lead: boolean;
  manage: LiveSessionManagement | null;
}

/** The tabs that apply: about, materials (trainers), a series' dates, registrations and waitlist (its leads). */
function detailTabs(t: I18n["t"], { session, trainer, materials, dates, lead, manage }: TabsFor) {
  return [
    { id: "about" as const, label: t("live.details.aboutTab") },
    trainer && materials && { id: "materials" as const, label: `${t("live.materials.title")} (${materials.length})` },
    dates.length > 1 && { id: "dates" as const, label: `${t("live.details.datesTab")} (${dates.length})` },
    lead &&
      manage && {
        id: "registrations" as const,
        label: `${t("live.manage.registrationsTab")} (${manage.registrations.length})`,
      },
    lead && session.waitlistEnabled && { id: "waitlist" as const, label: t("logistics.waitlist") },
  ].filter((x) => !!x);
}

/** What the page's head shows: the session, whether one leads it, its management, invite slug, cancelling. */
interface Head {
  session: LiveSession;
  lead: boolean;
  manage: LiveSessionManagement | null;
  slug: string | null;
  busy: boolean;
  cancel: () => Promise<void>;
}

/** The head: badges, title, time and host, and the actions (share, edit, cancel, start or join). */
function headElement({ t, dateTime, time }: I18n, { session, lead, manage, slug, busy, cancel }: Head) {
  const scheduled = session.status === "scheduled";
  const cancelled = session.status === "cancelled";
  const end = new Date(Date.parse(session.scheduledStart) + session.durationMinutes * 60_000).toISOString();
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={cancelled ? "slate" : session.status === "live" ? "amber" : "brand"}>
            {t(`live.status.${session.status}`)}
          </Badge>
          {session.series && (
            <Badge>{t("live.series.part", { index: session.series.index, count: session.series.count })}</Badge>
          )}
          <VisibilityBadge visibility={session.visibility} />
          {session.registered && <Badge tone="green">{t("live.registered")}</Badge>}
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight break-words text-brand-600">{session.title}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {dateTime(session.scheduledStart)} – {time(end)} · {t("live.hostedBy", { name: session.hostName })}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {lead && manage && !cancelled && <ShareInvite link={inviteLinkOf(slug, session.id, manage.inviteCode)} />}
        {!cancelled && session.status !== "ended" && (
          <>
            {lead && scheduled && (
              <>
                <Link href={`/live/${session.id}/edit`} className={buttonClass("secondary")}>
                  {t("live.details.edit")}
                </Link>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void cancel()}
                  className="text-red-600 dark:text-red-400"
                >
                  {t("live.details.cancel")}
                </Button>
              </>
            )}
            {session.kind === "online" && (
              <Link href={`/live/${session.id}`} className={buttonClass("primary")}>
                {session.status === "live"
                  ? t("live.details.join")
                  : lead
                    ? t("live.details.start")
                    : t("live.details.toLobby")}
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** What the open tab shows: the session, its management and materials, a series' dates, the token and id. */
interface PartOf {
  session: LiveSession;
  manage: LiveSessionManagement | null;
  materials: LiveMaterial[] | null;
  dates: LiveSession[];
  token: string;
  /** The session's id from the address. */
  id: string;
}

/** The open tab: about, materials, a series' dates, the registrations or the waitlist. */
function partElement(shown: string, { session, manage, materials, dates, token, id }: PartOf) {
  if (shown === "about") return <SessionAbout session={session} presenters={manage?.presenters} />;
  if (shown === "materials")
    return materials && <SessionMaterials materials={materials} fromCourse={!!session.courseId} />;
  if (shown === "dates") return <SeriesDates dates={dates} current={session.id} />;
  if (shown === "registrations") return manage && <RegistrationList registrations={manage.registrations} />;
  if (shown === "waitlist") return <ManageWaitlist token={token} id={id} />;
  return null;
}

/**
 * A planned session before it starts: everything about it, and for the host and admins its
 * invitation, registrations and prepared content, with editing, cancelling and starting it.
 * Only starting (or joining) leads on to the waiting room with camera and microphone. The parts
 * are tabs (no waterfall); the invite link sits behind "Share".
 */
export default function LiveSessionDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { session: auth } = useAuth();
  const i18n = useI18n();
  const { t } = i18n;
  const errorText = useErrorText();
  const [session, setSession] = useState<LiveSession | null>(null);
  const [manage, setManage] = useState<LiveSessionManagement | null>(null);
  const [materials, setMaterials] = useState<LiveMaterial[] | null>(null);
  const [dates, setDates] = useState<LiveSession[]>([]);
  const [slug, setSlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);

  const lead = !!auth && !!session && (session.hostId === auth.user.id || can(auth.user, "manageOrg"));
  const trainer = !!auth && can(auth.user, "teach");

  const load = useCallback(async () => {
    if (!auth) return;
    try {
      const { session: s } = await api.liveSummary(auth.token, id);
      setSession(s);
      if (s.series) {
        const { sessions } = await api.listLiveSessions(auth.token);
        setDates(
          sessions
            .filter((x) => x.series?.id === s.series!.id)
            .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart)),
        );
      }
      if (s.hostId === auth.user.id || can(auth.user, "manageOrg")) {
        void api.manageLiveSession(auth.token, id).then(setManage, () => {});
        void api.account(auth.token).then(
          (a) => setSlug(a.organisation?.slug ?? null),
          () => {},
        );
      }
      if (can(auth.user, "teach"))
        void api
          .live(auth.token, id)
          .materials()
          .then(
            (r) => setMaterials(r.materials),
            () => {},
          );
    } catch (e) {
      setError(errorText(e));
    }
  }, [auth, id, errorText]);
  useEffect(() => void load(), [load]);

  if (!auth) return null;
  if (error && !session) return <ErrorText error={error} />;
  if (!session) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;

  const scheduled = session.status === "scheduled";
  const cancelled = session.status === "cancelled";

  const cancel = async () => {
    const count = manage?.registrations.length ?? session.registrations;
    if (!(await askConfirm(t("live.details.cancelConfirm", { count })))) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.cancelLiveSession(auth.token, session.id);
      setNotice(
        [
          t("live.details.cancelledNotice", { count: r.notified }),
          r.refundsDue > 0 ? t("live.details.refundsDue", { count: r.refundsDue }) : null,
        ]
          .filter(Boolean)
          .join(" "),
      );
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const tabs = detailTabs(t, { session, trainer, materials, dates, lead, manage });
  const shown = tabs.some((x) => x.id === part) ? part : "about";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/live" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        ← {t("live.back")}
      </Link>
      {headElement(i18n, { session, lead, manage, slug, busy, cancel })}
      {!session.private && (
        <SessionAttendanceRow token={auth.token} session={session} lead={lead} onChanged={load} onError={setError} />
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {cancelled && (
        <p className="rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700">{t("live.details.isCancelled")}</p>
      )}
      {lead && scheduled && <p className="text-sm text-slate-500">{t("live.details.startHint")}</p>}
      <ErrorText error={error} />
      {session.waitlistEnabled && !cancelled && !lead && (
        <WaitlistPanel token={auth.token} id={id} onChange={() => void load()} />
      )}
      {tabs.length > 1 && <TabBar tabs={tabs} value={shown} onChange={setPart} label={session.title} />}
      {partElement(shown, { session, manage, materials, dates, token: auth.token, id })}
    </div>
  );
}

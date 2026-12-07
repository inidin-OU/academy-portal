"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { topics, type MentoringWorkspaceSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { rolesOf } from "@academy/contracts";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { WorkspaceList } from "@/components/mentoring/workspaces";
import { FindMentor } from "@/components/mentoring/find-mentor";
import { MentorSettings } from "@/components/mentoring/mentor-settings";
import { TabBar, useTab } from "@/components/tabs";

/** The page's parts, kept in the address (#workspaces, #find, #mentor). */
const TABS = ["workspaces", "find", "mentor"] as const;
type Tab = (typeof TABS)[number];

export default function MentoringPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [tab, setTab] = useTab<Tab>(TABS);
  // Mentors and mentees take part; the packages and prices are the administration's (/admin/mentoring),
  // where old links to them and administrators who do neither land.
  const takesPart = can(session?.user, "mentor") || rolesOf(session?.user).includes("mentee");
  useEffect(() => {
    if (session && (!takesPart || window.location.hash === "#prices") && can(session.user, "manageFinance"))
      router.replace("/admin/mentoring");
  }, [session, takesPart, router]);
  const [workspaces, setWorkspaces] = useState<MentoringWorkspaceSummary[] | null>(null);
  const load = useCallback(() => {
    if (session)
      api
        .mentoringWorkspaces(session.token)
        .then((r) => setWorkspaces(r.workspaces))
        .catch(() => setWorkspaces([]));
  }, [session]);
  useEffect(load, [load]);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const kind = (d as { kind?: string }).kind;
    if (kind === "booking" || kind === "mentoring.workspace" || kind === "mentoring.message") load();
  });

  if (!session) return null;
  const canMentor = can(session.user, "mentor");
  const active = workspaces?.filter((w) => w.status === "active").length ?? 0;
  const tabs: { id: Tab; label: string }[] = [
    ...(takesPart
      ? [
          {
            id: "workspaces" as Tab,
            label: active ? t("mentoring.tabs.workspacesCount", { count: active }) : t("mentoring.tabs.workspaces"),
          },
          { id: "find" as Tab, label: t("mentoring.tabs.find") },
        ]
      : []),
    ...(canMentor ? [{ id: "mentor" as Tab, label: t("mentoring.tabs.offer") }] : []),
  ];
  // The part shown follows the tab bar: a hash for a tab the person doesn't have (#mentor for a mentee)
  // shows the first one, not that tab's form.
  const shown: Tab = tabs.some((x) => x.id === tab) ? tab : (tabs[0]?.id ?? "workspaces");
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("mentoring.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("mentoring.subtitle")}</p>
      </div>
      <CheckoutReturn />
      <TabBar tabs={tabs} value={shown} onChange={setTab} label={t("mentoring.title")} />
      {shown === "workspaces" && <WorkspaceList workspaces={workspaces} onFind={() => setTab("find")} />}
      {shown === "find" && (
        <FindMentor
          onBooked={(b) => router.push(`/mentoring/${b.workspaceId}`)}
          onOffer={canMentor ? () => setTab("mentor") : undefined}
        />
      )}
      {shown === "mentor" && <MentorSettings />}
    </div>
  );
}

/** Back from the checkout: waits for the payment to confirm, then opens the workspace it went to. */
function CheckoutReturn() {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<"waiting" | "cancelled" | "slow" | null>(null);
  const token = session?.token;
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("checkout") === "cancelled") return setState("cancelled");
    const order = q.get("order");
    if (q.get("checkout") !== "success" || !order || !token) return;
    setState("waiting");
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      const o = await api.mentoringOrder(token, order).catch(() => null);
      if (o?.status === "paid" && o.workspaceId) {
        clearInterval(timer);
        router.replace(`/mentoring/${o.workspaceId}`);
      } else if (tries >= 30) {
        clearInterval(timer);
        setState("slow");
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [token, router]);
  if (!state) return null;
  return (
    <p
      role="status"
      className={`rounded-xl px-4 py-3 text-sm ${state === "cancelled" ? "bg-slate-100 text-slate-700" : "bg-teal-50 text-teal-800"}`}
    >
      {t(`mentoring.packages.checkout.${state}`)}
    </p>
  );
}

"use client";

import { TeamOrders, useTeamOrders } from "@/components/course-studio/team-orders";
import { KitsPanel } from "@/components/kits";
import { TabBar, useTab } from "@/components/tabs";
import { PageHeading } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

const PARTS = ["topics", "orders"] as const;

/**
 * The organisation's course studio (ADR 0161, 0245, 0252): its course factory. Trainers build its
 * topics step by step (tab "Topics") or have it make a course for teams (tab "Course orders"), which
 * lands as a draft to check and publish. Everything runs on the organisation's AI.
 */
export function OrgCourseStudio() {
  const { t } = useI18n();
  const { session } = useAuth();
  if (!session) return null;
  return <Studio token={session.token} title={t("commons.org.studio.title")} intro={t("commons.org.studio.intro")} />;
}

function Studio({ token, title, intro }: { token: string; title: string; intro: string }) {
  const { t } = useI18n();
  const [part, setPart] = useTab(PARTS);
  const orders = useTeamOrders(token);
  return (
    <div className="space-y-6">
      <PageHeading title={title} intro={intro} />
      <TabBar
        tabs={[
          { id: "topics", label: t("commons.org.studio.tabs.topics") },
          {
            id: "orders",
            label: orders.running
              ? t("commons.org.studio.tabs.ordersRunning", { count: orders.running })
              : t("commons.org.studio.tabs.orders"),
          },
        ]}
        value={part}
        onChange={setPart}
        label={title}
      />
      {part === "topics" && <KitsPanel token={token} canWrite canReview />}
      {part === "orders" && <TeamOrders token={token} state={orders} />}
    </div>
  );
}

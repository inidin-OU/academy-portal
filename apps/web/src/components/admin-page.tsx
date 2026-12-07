"use client";

// One part of the organisation's administration (Manage → …), with its topics and the tabs inside them.
import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ManagedCourses } from "@/components/author/managed-courses";
import { useAuth, can } from "@/lib/auth";
import { hasManagementDuty } from "@/lib/manages";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { PillTabs, useAddressHash, useSubTab, useTab } from "@/components/tabs";
import { PageHeading } from "@/components/ui";
import { AiFunctionsPanel } from "@/components/ai-functions-panel";
import { AiForLearners } from "@/components/ai-for-learners";
import { AuditPanel, KeysPanel, LtiPanel, ModelPanel, UsersPanel } from "@/components/admin";
import { SalesPanel } from "@/components/sales";
import { PaymentSettings } from "@/components/payment-settings";
import { OwnTaxRates } from "@/components/own-tax-rates";
import { MarketplaceStatement } from "@/components/marketplace-statement";
import { MarketplaceSeller } from "@/components/marketplace-seller";
import { MarketplaceStripe } from "@/components/marketplace-stripe";
import { MarketplaceMollie } from "@/components/marketplace-mollie";
import { MarketplaceMangopay } from "@/components/marketplace-mangopay";
import { MarketplaceAdyen } from "@/components/marketplace-adyen";
import { MarketplaceViva } from "@/components/marketplace-viva";
import { FoldedPanels } from "@/components/payments/panel-frame";
import { MarketplaceMissing } from "@/components/payments/marketplace-missing";
import { OwnViva } from "@/components/own-viva";
import { OwnAdyen } from "@/components/own-adyen";
import { AdminCourseOffers } from "@/components/course-offers";
import { OrganisationSettings } from "@/components/organisation-settings";
import { OrganisationMascotPanel } from "@/components/organisation-mascot";
import { ContractsNotice, OrganisationContractsPanel } from "@/components/organisation-contracts";
import { OrganisationTodosNotice } from "@/components/organisation-todos";
import { CertificateTemplateEditor } from "@/components/certificate-template";
import { IntegrationSettings } from "@/components/integration-settings";
import { LikenessConsents } from "@/components/likeness-consents";
import { LiveProviderApprovals } from "@/components/live-provider-approvals";
import { AiConnectionsPanel } from "@/components/ai-connections";
import { OrganisationTokens } from "@/components/access-tokens";
import { WebhooksPanel } from "@/components/webhooks";
import { MachineClientsPanel } from "@/components/machine-clients";
import { HrConnectionPanel } from "@/components/hr-connection";
import { HrEvidencePanel } from "@/components/hr-evidence";
import { SlackOrgPanel } from "@/components/slack";
import { DeliveryDefaultCard, MsTeamsPanel } from "@/components/msteams";
import { OutlookCalendarPanel } from "@/components/calendar";
import { RulesPanel } from "@/components/rules";
import { OrgSignInPanel } from "@/components/org-sign-in";
import { TeamsPanel } from "@/components/teams";
import { LearnersPanel } from "@/components/learners";
import { VouchersPanel } from "@/components/vouchers";
import { InvoicePaymentPanel } from "@/components/pay-on-invoice";
import { EmploymentPanel } from "@/components/management";
import { OrganisationPlanPanel } from "@/components/organisation-plan";
import { OrgCourseRequestsPanel } from "@/components/org-course-requests-panel";
import { KnowledgeProvidersPanel } from "@/components/knowledge-providers";
import { AgentRulePanel } from "@/components/agents/agent-rule";
import {
  adminHref,
  closedBecause,
  partIntro,
  partLabel,
  sectionsFor,
  useAdminScope,
  type AdminPart,
} from "@/lib/admin-parts";
import { helpFor, topicTab } from "@/lib/help-for";
import { MoreHelp } from "@/components/more-help";
import { useOperator } from "@/lib/portal";
export { ADMIN_PARTS, ADMIN_SECTIONS, ADMIN_SLUG, adminHref, adminPartOf, type AdminPart } from "@/lib/admin-parts";

const NO_SECTIONS: readonly string[] = [""];

/** One part of the administration on its own page (/admin/<part>); the menu lists the parts. */
export function AdminPage({ part: tab }: { part: AdminPart }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [salesVersion, setSalesVersion] = useState(0);
  const [sellerVersion, setSellerVersion] = useState(0);
  const operator = useOperator();
  const scope = useAdminScope();
  const sections = sectionsFor(session?.user, tab, scope);
  // The menu lists the topics of the part; the address (#hr) says which one is open.
  const [section] = useTab(sections ?? NO_SECTIONS);
  const address = useAddressHash();
  if (!session) return null;
  // Not for their roles, or an internal organisation that never sold (ADR 0485): the page says why.
  const closed = closedBecause(session.user, tab, sections);
  if (closed) return <p className="max-w-2xl text-sm text-slate-500">{t(closed)}</p>;
  const owner = can(session.user, "manageKeys");
  const { token } = session;
  const is = (part: AdminPart, name?: string) => tab === part && (!name || section === name);
  // The guide to this part, topic or the topic's open tab (#profile/page), as the header's help button finds it
  // (lib/help-for.ts). A tab chosen before the address named the topic stands alone (#page): it is the open topic's.
  const guide = helpFor(
    adminHref(tab),
    { teaches: can(session.user, "teach"), manages: hasManagementDuty(session.user) },
    topicTab(section, address),
  )?.replace(/^\/help#/, "");

  const parts: PartOf = { is, token, section, t, me: session.user };
  const versions: Versions = { salesVersion, setSalesVersion, sellerVersion, setSellerVersion };

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow={sections ? t(partLabel(tab, scope)) : t("admin.title")}
        title={sections ? t(`admin.sections.${section}` as MessageKey) : t(partLabel(tab, scope))}
        intro={t(partIntro(tab, scope))}
        note={guide && <MoreHelp to={guide} className="mt-2" />}
      />
      {can(session.user, "manageOrg") && operator.mode === "saas" && !is("organisation", "contracts") && (
        <ContractsNotice token={token} />
      )}
      {can(session.user, "manageOrg") && <OrganisationTodosNotice token={token} />}
      {peopleElement(parts)}
      {organisationElement(parts)}
      {salesElement(parts, versions)}
      {integrationsElement(parts, owner)}
      {tab === "security" && <SecuritySection section={section} token={token} owner={owner} />}
    </div>
  );
}

/** What a part's topics render with: which topic is open, the person's token and texts, and who they are. */
interface PartOf {
  is: (part: AdminPart, name?: string) => boolean;
  token: string;
  section: string;
  t: ReturnType<typeof useI18n>["t"];
  me: NonNullable<ReturnType<typeof useAuth>["session"]>["user"];
}

/** Counters that reload the sales panels after a payment or seller setting changed. */
interface Versions {
  salesVersion: number;
  setSalesVersion: Dispatch<SetStateAction<number>>;
  sellerVersion: number;
  setSellerVersion: Dispatch<SetStateAction<number>>;
}

/** Manage → People, Learners and Teams. */
function peopleElement({ is, token, me }: PartOf) {
  return (
    <>
      {is("people", "staff") && <UsersPanel token={token} me={me} />}
      {is("people", "employment") && <EmploymentPanel token={token} />}
      {is("learners") && <LearnersPanel token={token} />}
      {is("teams", "teams") && <TeamsPanel token={token} />}
      {is("teams", "rules") && <RulesPanel token={token} />}
    </>
  );
}

/** Manage → Organisation, Sign-in and Plan. */
function organisationElement({ is, token, section, t }: PartOf) {
  return (
    <>
      {is("organisation", "profile") && <OrganisationSettings token={token} />}
      {is("organisation", "contracts") && <OrganisationContractsPanel token={token} />}
      {is("organisation", "certificate") && <CertificateTemplateEditor token={token} courseId={null} />}
      {is("organisation", "courses") && (
        <SectionTabs
          topic={section}
          label={t("admin.sections.courses")}
          tabs={[
            { id: "requests", node: <OrgCourseRequestsPanel token={token} /> },
            // Pause, archive, delete every course of the organisation (ADR 0566).
            { id: "status", node: <ManagedCourses token={token} /> },
            {
              id: "knowledge",
              node: <KnowledgeProvidersPanel token={token} base="/v1/admin/knowledge-providers" canWrite />,
            },
          ]}
        />
      )}
      {is("organisation", "mascot") && <OrganisationMascotPanel token={token} />}
      {is("signin") && <OrgSignInPanel token={token} />}
      {is("plan") && <OrganisationPlanPanel token={token} />}
    </>
  );
}

/** Manage → Sales: sales, payments, vouchers and offers. */
function salesElement(
  { is, token, section, t }: PartOf,
  { salesVersion, setSalesVersion, sellerVersion, setSellerVersion }: Versions,
) {
  return (
    <>
      {is("sales", "sales") && <SalesPanel key={salesVersion} token={token} />}
      {is("sales", "payments") && (
        <SectionTabs
          topic={section}
          label={t("admin.sections.payments")}
          tabs={[
            {
              id: "methods",
              node: (
                <>
                  <PaymentSettings token={token} onChange={() => setSalesVersion((v) => v + 1)} />
                  <OwnViva token={token} onChange={() => setSalesVersion((v) => v + 1)} />
                  <OwnAdyen token={token} onChange={() => setSalesVersion((v) => v + 1)} />
                  <InvoicePaymentPanel key={salesVersion} token={token} />
                </>
              ),
            },
            { id: "taxes", node: <OwnTaxRates key={`tax-${salesVersion}`} token={token} /> },
            {
              id: "marketplace",
              node: (
                <FoldedPanels>
                  <MarketplaceStatement token={token} version={sellerVersion} />
                  <MarketplaceSeller token={token} onChange={() => setSellerVersion((v) => v + 1)} />
                  <MarketplaceStripe token={token} />
                  <MarketplaceMollie token={token} />
                  <MarketplaceMangopay token={token} />
                  <MarketplaceAdyen token={token} />
                  <MarketplaceViva token={token} />
                  <MarketplaceMissing token={token} />
                </FoldedPanels>
              ),
            },
          ]}
        />
      )}
      {is("sales", "vouchers") && <VouchersPanel token={token} />}
      {is("sales", "offers") && <AdminCourseOffers token={token} />}
    </>
  );
}

/** Manage → Integrations: AI, HR, chat and developers. */
function integrationsElement({ is, token, section, t }: PartOf, owner: boolean) {
  return (
    <>
      {is("integrations", "ai") && (
        <SectionTabs
          topic={section}
          label={t("admin.sections.ai")}
          tabs={[
            { id: "learners", node: <AiForLearners token={token} /> },
            { id: "functions", node: <AiFunctionsPanel token={token} /> },
            { id: "providers", node: <AiConnectionsPanel token={token} prefix="/v1/admin/ai" /> },
            { id: "services", node: <IntegrationSettings token={token} /> },
            { id: "live", node: <LiveProviderApprovals token={token} /> },
            { id: "likeness", node: <LikenessConsents token={token} /> },
          ]}
        />
      )}
      {is("integrations", "hr") && (
        <SectionTabs
          topic={section}
          label={t("admin.sections.hr")}
          tabs={[
            { id: "connection", node: <HrConnectionPanel token={token} /> },
            { id: "evidence", node: <HrEvidencePanel token={token} /> },
          ]}
        />
      )}
      {is("integrations", "chat") && (
        <SectionTabs
          topic={section}
          label={t("admin.sections.chat")}
          tabs={[
            { id: "msteams", node: <MsTeamsPanel token={token} /> },
            { id: "slack", node: <SlackOrgPanel token={token} /> },
            { id: "calendar", node: <OutlookCalendarPanel token={token} /> },
            { id: "delivery", node: <DeliveryDefaultCard token={token} /> },
          ]}
        />
      )}
      {is("integrations", "developers") && (
        <SectionTabs
          topic={section}
          label={t("admin.sections.developers")}
          tabs={[
            { id: "tokens", node: <OrganisationTokens token={token} /> },
            { id: "webhooks", node: <WebhooksPanel token={token} /> },
            { id: "machines", node: <MachineClientsPanel token={token} /> },
            ...(owner ? [{ id: "lti", node: <LtiPanel token={token} /> }] : []),
          ]}
        />
      )}
    </>
  );
}

/** Manage → Security: the log, keys and the language model, and the rule for AI agents (ADR 0503). */
function SecuritySection({ section, token, owner }: { section: string; token: string; owner: boolean }) {
  const { t } = useI18n();
  if (section === "log") return <AuditPanel token={token} />;
  if (section === "agents") return <AgentRulePanel />;
  if (section !== "keys") return null;
  return (
    <SectionTabs
      topic={section}
      label={t("admin.sections.keys")}
      tabs={[
        {
          id: "keys",
          node: (
            <>
              <p className="text-sm text-slate-500">{t("admin.advanced.intro")}</p>
              <KeysPanel token={token} owner={owner} />
            </>
          ),
        },
        { id: "model", node: <ModelPanel token={token} canFit /> },
      ]}
    />
  );
}

type SubTab = { id: string; node: ReactNode };

/**
 * The tabs inside a topic of the administration (one part at a time instead of every
 * panel stacked): kept after a slash in the address (#ai/providers), so a link opens them. A tab
 * whose panels all have nothing to show for this organisation says so.
 */
function SectionTabs({ tabs, label, topic }: { tabs: SubTab[]; label: string; topic: string }) {
  const { t } = useI18n();
  const [tab, setTab] = useSubTab(
    tabs.map((x) => x.id),
    topic,
  );
  const current = tabs.find((x) => x.id === tab) ?? tabs[0]!;
  // Panels show nothing while they load: only say "nothing here" once they had a moment.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    setSettled(false);
    const timer = setTimeout(() => setSettled(true), 1500);
    return () => clearTimeout(timer);
  }, [current.id]);
  return (
    <div className="space-y-6">
      <PillTabs
        tabs={tabs.map((x) => ({ id: x.id, label: t(`admin.subtabs.${x.id}` as MessageKey) }))}
        value={current.id}
        onChange={setTab}
        label={label}
      />
      <div key={current.id} className="peer space-y-8">
        {current.node}
      </div>
      {/* Empty also when a tab's folded panels (`FoldedPanels`, `data-folded`) all show nothing. */}
      {settled && (
        <p className="hidden text-sm text-slate-500 peer-empty:block peer-has-[>[data-folded]:empty]:block">
          {t("admin.subtabs.nothingHere")}
        </p>
      )}
    </div>
  );
}

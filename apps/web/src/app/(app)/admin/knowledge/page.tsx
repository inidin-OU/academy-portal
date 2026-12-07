"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  ConnectorCatalogEntry,
  KnowledgeConnectorView,
  KnowledgeSettingsView,
  KnowledgeSourceView,
  KnowledgeTopicView,
} from "@academy/contracts";
import { useAuth, can } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useFeatures } from "@/lib/features";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/use-error-text";
import { Card, ErrorText } from "@/components/ui";
import { TabBar, useTab } from "@/components/tabs";
import { Fold } from "@/components/fold";
import { AiNotConnected } from "@/components/ai-not-connected";
import { ConnectorsPanel } from "@/components/knowledge/connectors";
import { SourcesPanel } from "@/components/knowledge/sources";
import { DocumentsPanel } from "@/components/knowledge/documents";
import { TopicsPanel } from "@/components/knowledge/topics";
import { AccessPanel } from "@/components/knowledge/access";
import { UploadsTab } from "@/components/knowledge/uploads";
import { PrivacyPanel } from "@/components/knowledge/privacy";
import { KnowledgeOff, KnowledgeOn } from "@/components/knowledge/settings";

const TABS = ["connectors", "sources", "uploads", "documents", "review", "topics", "access", "privacy"] as const;

/**
 * Knowledge sources (ADR 0016): connectors, their sources, the documents, the review list and topics.
 * The organisation's administrators switch them on once the platform allows them, within its limits (ADR 0022).
 */
export default function KnowledgePage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const features = useFeatures();
  const [tab, setTab] = useTab(TABS);
  const [catalog, setCatalog] = useState<{ catalog: ConnectorCatalogEntry[]; hosting: boolean } | null>(null);
  const [connectors, setConnectors] = useState<KnowledgeConnectorView[] | null>(null);
  const [sources, setSources] = useState<KnowledgeSourceView[]>([]);
  const [topics, setTopics] = useState<KnowledgeTopicView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<KnowledgeSettingsView | null>(null);
  const token = session?.token;
  const enabled = settings?.active === true;
  const managesOrg = !!session && can(session.user, "manageOrg");

  useEffect(() => {
    if (!token || !managesOrg) return;
    api.knowledge.settings(token).then(setSettings, (err) => setError(errorText(err)));
  }, [token, managesOrg, errorText]);

  const load = useCallback(() => {
    if (!token) return;
    Promise.all([
      api.knowledge.catalog(token),
      api.knowledge.connectors(token),
      api.knowledge.sources(token),
      api.knowledge.topics(token),
    ]).then(
      ([c, k, s, x]) => {
        setCatalog(c);
        setConnectors(k.connectors);
        setSources(s.sources);
        setTopics(x.topics);
      },
      (err) => setError(errorText(err)),
    );
  }, [token, errorText]);
  // Online states and counts move while connectors work: look again when their tabs are opened.
  const loaded = connectors !== null;
  useEffect(() => {
    if (enabled && (!loaded || tab === "connectors" || tab === "sources")) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only a tab switch reloads, not the first load landing: listing `loaded` would load everything a second time as soon as it arrives.
  }, [tab, enabled, load]);

  if (!session) return null;
  if (!can(session.user, "manageOrg")) return <p className="text-sm text-slate-500">{t("admin.notForYourRoles")}</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("knowledge.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">{t("knowledge.subtitle")}</p>
      </div>
      {!settings ? (
        error ? (
          <ErrorText error={error} />
        ) : (
          <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>
        )
      ) : !enabled ? (
        <KnowledgeOff token={session.token} settings={settings} onChange={setSettings} />
      ) : (
        <>
          {/* The switch and limits fold to one line above the parts. */}
          <Fold title={t("knowledge.settingsFold")} tone="muted">
            <KnowledgeOn token={session.token} settings={settings} onChange={setSettings} />
          </Fold>
          {/* Documents wait for their analysis (and topics, contradictions) until a language model is connected. */}
          {features && !features.languageModel && (
            <Card>
              <AiNotConnected />
            </Card>
          )}
          <TabBar tabs={TABS.map((id) => ({ id, label: t(`knowledge.tabs.${id}`) }))} value={tab} onChange={setTab} />
          <ErrorText error={error} />
          {!connectors || !catalog ? (
            !error && <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>
          ) : (
            <>
              {tab === "connectors" && (
                <ConnectorsPanel
                  token={session.token}
                  catalog={catalog.catalog}
                  hosting={catalog.hosting}
                  connectors={connectors}
                  onChange={setConnectors}
                />
              )}
              {tab === "sources" && (
                <SourcesPanel token={session.token} connectors={connectors} sources={sources} onChange={setSources} />
              )}
              {tab === "uploads" && <UploadsTab token={session.token} admin />}
              {tab === "documents" && <DocumentsPanel token={session.token} sources={sources} topics={topics} />}
              {tab === "review" && (
                <DocumentsPanel key="review" token={session.token} sources={sources} topics={topics} review />
              )}
              {tab === "topics" && <TopicsPanel token={session.token} onTopics={setTopics} />}
              {
                {
                  access: <AccessPanel token={session.token} />,
                  privacy: <PrivacyPanel token={session.token} />,
                }[tab as "access" | "privacy"]
              }
            </>
          )}
        </>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { AGENT_SKILL_CLIENTS, type AgentSkillClient, type AgentSkillsInfo } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { Fold } from "@/components/fold";
import { MoreHelp } from "@/components/more-help";
import { Steps } from "@/components/steps";
import { api } from "@/lib/api";
import { saveBlob } from "@/lib/api-core";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The version of the last package this browser downloaded: only to say that a newer one exists. */
const SEEN = "academy.agentSkills.downloaded";
const readSeen = (): string | null => {
  try {
    return localStorage.getItem(SEEN);
  } catch {
    return null;
  }
};
const writeSeen = (version: string) => {
  try {
    localStorage.setItem(SEEN, version);
  } catch {
    // A browser without storage only misses the update notice.
  }
};

type SkillKey = "basics" | "learner" | "trainer" | "mentor" | "admin" | "hr" | "finance";
/** `academy-trainer` → `trainer`, the key of its name in the texts. */
const short = (id: string) => id.replace(/^academy-/, "") as SkillKey;

/**
 * Skills for the person's own assistant (ADR 0502): the ones their roles get, packed for Claude or
 * Codex, with how to install them. The package holds the MCP address, never a credential.
 */
export function AgentSkills({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [info, setInfo] = useState<AgentSkillsInfo | null>(null);
  const [seen, setSeen] = useState<string | null>(null);
  const [busy, setBusy] = useState<AgentSkillClient | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSeen(readSeen());
    api.agentSkills(token).then(setInfo, (e) => setError(errorText(e)));
  }, [token, errorText]);

  async function get(client: AgentSkillClient) {
    if (!info) return;
    setBusy(client);
    setError(null);
    try {
      saveBlob(await api.agentSkillsPackage(token, client), `academy-${client}.zip`);
      writeSeen(info.version);
      setSeen(info.version);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const outdated = !!info && !!seen && seen !== info.version;
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("portal.agents.skills.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("portal.agents.skills.intro")}</p>
      </div>
      {info && (
        <>
          <div>
            <h3 className="text-sm font-semibold">{t("portal.agents.skills.yours")}</h3>
            <ul className="mt-1 space-y-1 text-sm">
              {info.skills.map((s) => (
                <li key={s.id}>
                  <span className="font-medium">{t(`portal.agents.skills.names.${short(s.id)}`)}</span>
                  <span className="text-slate-500"> · {t(`portal.agents.skills.about.${short(s.id)}`)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {AGENT_SKILL_CLIENTS.map((c) => (
              <Button key={c} variant="secondary" disabled={busy !== null} onClick={() => void get(c)}>
                {t(`portal.agents.skills.download.${c}`)}
              </Button>
            ))}
            <span className="text-xs text-slate-500">
              {t("portal.agents.skills.version", { version: info.version })}
            </span>
          </div>
          {outdated && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
              {t("portal.agents.skills.updated")}
            </p>
          )}
          <Fold title={t("portal.agents.skills.howTitle")} meta={t("portal.agents.skills.howMeta")}>
            <Steps
              title={t("portal.agents.skills.claudeTitle")}
              steps={[
                { text: t("portal.agents.skills.claudeUpload") },
                { text: t("portal.agents.skills.claudeConnect") },
                { text: t("portal.agents.skills.claudeCode") },
                { text: t("portal.agents.skills.claudeCodeSignIn") },
              ]}
            />
            <Steps
              title={t("portal.agents.skills.codexTitle")}
              className="mt-4"
              steps={[
                { text: t("portal.agents.skills.codexCopy") },
                {
                  text: t("portal.agents.skills.codexServer"),
                  values: [`codex mcp add academy --url ${info.mcpUrl}`, "codex mcp login academy"],
                },
                { text: t("portal.agents.skills.codexApp") },
              ]}
            />
            <p className="mt-3 text-xs text-slate-500">{t("portal.agents.skills.noCredential")}</p>
            <MoreHelp to="assistant-skills" />
          </Fold>
        </>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

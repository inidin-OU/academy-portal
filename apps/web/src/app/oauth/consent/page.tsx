"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { OAuthClientView } from "@academy/contracts";
import { AgentScopeList } from "@/components/access-tokens";
import { AgentRuleNotice, useMyAgentRule } from "@/components/agents/agent-rule";
import { AuthCard } from "@/components/auth-card";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

interface Ask {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state?: string;
  /** What the agent asked to be allowed (OAuth scope string), passed back as asked. */
  scope?: string;
}

/**
 * Where an AI agent (Claude, ChatGPT, …) sends people to connect to their Academy account. They
 * sign in as usual, see who asks, and allow or deny; the answer goes back to the agent.
 */
export default function ConsentPage() {
  const { session, ready } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [client, setClient] = useState<OAuthClientView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Translated when shown, not when found: the texts may not be loaded yet.
  const [broken, setBroken] = useState(false);
  // The organisation's rule for agents (ADR 0503): off, and there is nothing to allow.
  const rule = useMyAgentRule();
  const off = rule?.rule === "off";

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const clientId = q.get("client_id");
    const redirectUri = q.get("redirect_uri");
    const codeChallenge = q.get("code_challenge");
    if (!clientId || !redirectUri || !codeChallenge) {
      setBroken(true);
      return;
    }
    const scope = q.get("scope") ?? undefined;
    setAsk({
      clientId,
      redirectUri,
      codeChallenge,
      ...(q.get("state") ? { state: q.get("state")! } : {}),
      ...(scope ? { scope } : {}),
    });
  }, []);

  // Which agent asks: read signed in (ADR 0337), once the person is.
  const token = session?.token ?? null;
  const clientId = ask?.clientId ?? null;
  const scope = ask?.scope;
  useEffect(() => {
    if (!token || !clientId) return;
    api.oauthClient(token, clientId, scope).then(
      (r) => setClient(r.client),
      (e) => setError(errorText(e)),
    );
  }, [token, clientId, scope, errorText]);

  useEffect(() => {
    if (ready && !session)
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [ready, session, router]);

  async function answer(allow: boolean) {
    if (!session || !ask) return;
    setBusy(true);
    setError(null);
    try {
      const { redirect } = await api.authorizeAgent(session.token, { ...ask, allow });
      window.location.assign(redirect);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  if (!session) return null;
  return (
    <AuthCard
      title={client ? t("portal.agents.consent.title", { name: client.name }) : t("portal.agents.consent.titleUnknown")}
    >
      <div className="space-y-4 text-sm">
        <p>{t("portal.agents.consent.as", { name: session.user.name, email: session.user.email })}</p>
        <AgentCan client={client} readOnly={rule?.rule === "read_only"} />
        {client && (
          <p className="text-xs text-slate-500">
            {t("portal.agents.consent.sendsTo", { hosts: client.redirectHosts.join(", ") })}
          </p>
        )}
        <AgentRuleNotice rule={rule} where="consent" />
        {/* "Only allow this if …" has nothing to say while there is no Allow. */}
        {!off && <p className="text-xs text-slate-500">{t("portal.agents.consent.warning")}</p>}
        <ErrorText error={error ?? (broken ? t("portal.agents.consent.broken") : null)} />
        <Answers
          canDeny={!busy && !!ask}
          canAllow={!busy && !!ask && !!client?.scopes.length}
          off={off}
          onAnswer={(allow) => void answer(allow)}
        />
      </div>
    </AuthCard>
  );
}

/**
 * What the agent can do. While the organisation lets agents only read (ADR 0503), the list names nothing an
 * agent can't do there.
 */
function AgentCan({ client, readOnly }: { client: OAuthClientView | null; readOnly: boolean }) {
  const { t } = useI18n();
  return (
    <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950">
      <p className="font-medium">{t("portal.agents.consent.canTitle")}</p>
      {client && client.scopes.length === 0 ? (
        <p className="mt-2 text-slate-600 dark:text-slate-300">{t("portal.agents.consent.nothing")}</p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
          {!client || client.scopes.includes("mcp") ? (
            <>
              <li>{t("portal.agents.consent.canRead")}</li>
              {!readOnly && <li>{t("portal.agents.consent.canAct")}</li>}
            </>
          ) : (
            <AgentScopeList scopes={readOnly ? client.scopes.filter((s) => s === "learn:read") : client.scopes} />
          )}
          <li>{t("portal.agents.consent.sameRights")}</li>
        </ul>
      )}
    </div>
  );
}

/** Deny, and Allow unless the organisation switched agents off (then only the notice above explains why). */
function Answers(props: { canDeny: boolean; canAllow: boolean; off: boolean; onAnswer: (allow: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" disabled={!props.canDeny} onClick={() => props.onAnswer(false)}>
        {t("portal.agents.consent.deny")}
      </Button>
      {!props.off && (
        <Button disabled={!props.canAllow} onClick={() => props.onAnswer(true)}>
          {t("portal.agents.consent.allow")}
        </Button>
      )}
    </div>
  );
}

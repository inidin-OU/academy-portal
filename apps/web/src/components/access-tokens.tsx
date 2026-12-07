"use client";
/** Personal access tokens for AI assistants (MCP), and the organisation's list of them for administrators. */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  AccessTokenView,
  AccountInfo,
  CreatedAccessToken,
  OrganisationAccessTokenView,
  ConnectedAgent,
  OAuthScope,
} from "@academy/contracts";
import { PasswordInput } from "@/components/auth-card";
import { confirmWithPasskey, passkeyCancelled } from "@/lib/passkeys";
import { confirmWays } from "./access-token-confirm";
import { FormDialog } from "@/components/form-dialog";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useRoleNames } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { Steps } from "@/components/steps";
import { Fold } from "@/components/fold";

function ReadOnlyBadge() {
  const { t } = useI18n();
  return (
    <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-xs font-normal text-sky-800 dark:bg-sky-900/40 dark:text-sky-200">
      {t("account.tokens.readOnlyBadge")}
    </span>
  );
}

export function CopyBox({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-start gap-2">
      <code
        aria-label={label}
        className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 px-3 py-2 text-xs dark:bg-slate-800"
      >
        {value}
      </code>
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? t("account.tokens.copied") : t("account.tokens.copy")}
      </Button>
    </div>
  );
}

/** "Create token", locked with the reason while the person's organisation has switched agents off (ADR 0503). */
/** In the token dialog: the organisation lets agents only read anyway (ADR 0503), whatever the token's own choice. */
function OrgReadOnly({ organisation }: { organisation?: string | null }) {
  const { t } = useI18n();
  if (!organisation) return null;
  return (
    <span className="mt-1 block text-amber-800 dark:text-amber-200" data-testid="token-org-read-only">
      {t("account.tokens.orgReadOnly", { organisation })}
    </span>
  );
}

function CreateTokenButton({ agentsOff, onClick }: { agentsOff: string | null; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={!!agentsOff} onClick={onClick}>
        {t("account.tokens.create")}
      </Button>
      {agentsOff && (
        <p className="text-sm text-slate-500">{t("account.tokens.agentsOff", { organisation: agentsOff })}</p>
      )}
    </div>
  );
}

/**
 * Personal access tokens for MCP clients (Claude and others), with setup instructions. Making one
 * asks for the password and second step, or a passkey (ADR 0371): an open session alone is not enough.
 * While the person's organisation has switched AI agents off (`agentsOff`, its name), no new token is
 * made (ADR 0503); the ones the person has stay listed and can be revoked. While it lets agents only
 * read (`agentsReadOnly`, its name), the dialog says so next to the token's own choice.
 */
export function AccessTokens({
  token,
  account,
  agentsOff,
  agentsReadOnly,
}: {
  token: string;
  account: AccountInfo | null;
  agentsOff: string | null;
  agentsReadOnly?: string | null;
}) {
  const { t, date, relative } = useI18n();
  const errorText = useErrorText();
  const [tokens, setTokens] = useState<AccessTokenView[] | null>(null);
  const [mcpUrl, setMcpUrl] = useState("");
  const [name, setName] = useState("");
  const [days, setDays] = useState("90");
  const [readOnly, setReadOnly] = useState(false);
  const [created, setCreated] = useState<CreatedAccessToken | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const { hasPassword, hasCode, hasPasskey } = confirmWays(account);

  const load = useCallback(() => {
    api.myTokens(token).then(
      (r) => {
        // Git tokens are kept in the lab's Git area (ADR 0188).
        setTokens(r.tokens.filter((x) => x.scope !== "git"));
        setMcpUrl(r.mcpUrl);
      },
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function make(
    confirm: () => Promise<{
      password?: string;
      code?: string;
      passkey?: { challengeId: string; response: Record<string, unknown> };
    }>,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createToken(token, {
        name: name.trim(),
        expiresInDays: days === "never" ? null : Number(days),
        readOnly,
        ...(await confirm()),
      });
      setCreated(res);
      setCreating(false);
      setName("");
      setPassword("");
      setCode("");
      load();
    } catch (err) {
      if (!passkeyCancelled(err)) setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  function create(e: FormEvent) {
    e.preventDefault();
    void make(async () => ({ ...(hasPassword ? { password } : {}), ...(hasCode && code ? { code } : {}) }));
  }

  async function revoke(item: AccessTokenView) {
    if (!(await askConfirm(t("account.tokens.revokeConfirm", { name: item.name })))) return;
    setError(null);
    try {
      await api.revokeToken(token, item.id);
      if (created?.token.id === item.id) setCreated(null);
      setNotice(t("account.tokens.revoked"));
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const command = `claude mcp add --transport http academy ${mcpUrl} --header "Authorization: Bearer ${created?.secret ?? "<token>"}"`;
  // Codex reads the token from an environment variable, so it never sits in its config file.
  const codexConfig = `[mcp_servers.academy]
url = "${mcpUrl}"
bearer_token_env_var = "ACADEMY_TOKEN"`;

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("account.tokens.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("account.tokens.hint")}</p>
      </div>

      <CreateTokenButton agentsOff={agentsOff} onClick={() => (setError(null), setCreating(true))} />
      {/* Creating a key in a window; the new key shows once on the page afterwards. */}
      <FormDialog
        open={creating}
        onClose={() => setCreating(false)}
        size="lg"
        title={t("account.tokens.create")}
        dirty={!!name.trim()}
      >
        <ErrorText error={error} />
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <Field label={t("account.tokens.name")}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("account.tokens.namePlaceholder")}
              maxLength={80}
              required
            />
          </Field>
          <Field label={t("account.tokens.expires")}>
            <Select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="30">{t("account.tokens.days30")}</option>
              <option value="90">{t("account.tokens.days90")}</option>
              <option value="365">{t("account.tokens.days365")}</option>
              <option value="never">{t("account.tokens.never")}</option>
            </Select>
          </Field>
          <Button type="submit" disabled={busy || !name.trim() || (hasPassword && !password)}>
            {t("account.tokens.create")}
          </Button>
          <div className="grid gap-3 sm:col-span-3 sm:grid-cols-2">
            <p className="text-xs text-slate-500 sm:col-span-2">{t("account.tokens.confirmHint")}</p>
            {hasPassword ? (
              <Field label={t("account.tokens.password")}>
                <PasswordInput
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </Field>
            ) : (
              <p className="text-xs text-slate-500 sm:col-span-2">{t("account.tokens.recentSignIn")}</p>
            )}
            {hasCode && (
              <Field label={t("account.tokens.code")}>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
            )}
            {hasPasskey && (
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || !name.trim()}
                  onClick={() => void make(async () => ({ passkey: await confirmWithPasskey(token, "token") }))}
                >
                  {t("account.tokens.withPasskey")}
                </Button>
              </div>
            )}
          </div>
          <label className="flex items-start gap-3 text-sm sm:col-span-3">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={readOnly}
              onChange={(e) => setReadOnly(e.target.checked)}
            />
            <span>
              <span className="font-medium">{t("account.tokens.readOnly")}</span>
              <span className="block text-slate-500">{t("account.tokens.readOnlyHint")}</span>
              <OrgReadOnly organisation={agentsReadOnly} />
            </span>
          </label>
        </form>
      </FormDialog>

      {created && (
        <div
          className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700/60 dark:bg-amber-900/20"
          role="status"
        >
          <p className="text-sm font-medium">{t("account.tokens.created")}</p>
          <CopyBox value={created.secret} label={created.token.name} />
        </div>
      )}
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      {!creating && <ErrorText error={error} />}

      {tokens && tokens.length === 0 && <p className="text-sm text-slate-500">{t("account.tokens.none")}</p>}
      {tokens && tokens.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {tokens.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {item.name}
                  {item.readOnly && <ReadOnlyBadge />}
                </p>
                <p className="break-all text-xs text-slate-500">
                  <code>{item.prefix}…</code> ·{" "}
                  {item.lastUsedAt
                    ? t("account.tokens.lastUsed", { when: relative(item.lastUsedAt) })
                    : t("account.tokens.neverUsed")}{" "}
                  ·{" "}
                  {item.expiresAt
                    ? t("account.tokens.expiresOn", { date: date(item.expiresAt) })
                    : t("account.tokens.noExpiry")}
                </p>
              </div>
              <Button variant="ghost" onClick={() => revoke(item)}>
                {t("account.tokens.revoke")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {/* The setup as numbered steps, folded. */}
      {mcpUrl && (
        <Fold title={t("account.tokens.setupTitle")} meta={t("account.tokens.setupMeta")}>
          <Steps
            steps={[
              { label: t("account.tokens.serverUrl"), text: t("account.tokens.setupServer"), values: [mcpUrl] },
              { text: t("account.tokens.setupClaudeCode"), values: [command] },
              { text: t("account.tokens.setupCodex"), values: [codexConfig] },
              { text: t("account.tokens.setupOther") },
              { text: t("account.tokens.toolsets") },
            ]}
          />
          <p className="text-xs text-slate-500">{t("account.tokens.keepSafe")}</p>
        </Fold>
      )}
    </Card>
  );
}

/** Admin → Integrations: every AI assistant connected in the organisation, revocable. */
export function OrganisationTokens({ token }: { token: string }) {
  const { t, date, relative } = useI18n();
  const roleNames = useRoleNames();
  const errorText = useErrorText();
  const [tokens, setTokens] = useState<OrganisationAccessTokenView[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.organisationTokens(token).then(
      (r) => setTokens(r.tokens),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function revoke(item: OrganisationAccessTokenView) {
    if (!(await askConfirm(t("admin.assistants.revokeConfirm", { name: item.name, person: item.owner.name })))) return;
    setError(null);
    try {
      await api.revokeOrganisationToken(token, item.id);
      setNotice(t("account.tokens.revoked"));
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.assistants.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.assistants.intro")}</p>
        <MoreHelp to="integrations/ai-assistants-mcp" />
      </div>
      {tokens && tokens.length === 0 && <p className="text-sm text-slate-500">{t("admin.assistants.none")}</p>}
      {tokens && tokens.length > 0 && (
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
          {tokens.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{item.name}</span>
                {item.readOnly && <ReadOnlyBadge />}{" "}
                <code className="rounded bg-slate-100 px-1 text-xs dark:bg-slate-800">{item.prefix}…</code>
                <span className="block text-xs text-slate-500">
                  {t("admin.assistants.owner", { name: item.owner.name, email: item.owner.email })} ·{" "}
                  {roleNames(item.owner)}
                </span>
              </span>
              <span className="text-xs text-slate-500">
                {item.lastUsedAt
                  ? t("account.tokens.lastUsed", { when: relative(item.lastUsedAt) })
                  : t("account.tokens.neverUsed")}
                {" · "}
                {item.expiresAt
                  ? t("account.tokens.expiresOn", { date: date(item.expiresAt) })
                  : t("account.tokens.noExpiry")}
              </span>
              <Button variant="ghost" className="px-2.5 py-1 text-xs text-red-600" onClick={() => void revoke(item)}>
                {t("account.tokens.revoke")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

/** What an agent with fewer scopes than everything may do, one point each (ADR 0341). */
export function AgentScopeList({ scopes }: { scopes: readonly OAuthScope[] }) {
  const { t } = useI18n();
  const text: Record<Exclude<OAuthScope, "mcp">, string> = {
    "learn:read": t("portal.agents.scope.learnRead"),
    "learn:write": t("portal.agents.scope.learnWrite"),
    messages: t("portal.agents.scope.messages"),
    purchase: t("portal.agents.scope.purchase"),
    voice: t("portal.agents.scope.voice"),
  };
  return (
    <>
      {scopes
        .filter((s): s is Exclude<OAuthScope, "mcp"> => s !== "mcp")
        .map((s) => (
          <li key={s}>{text[s]}</li>
        ))}
    </>
  );
}

/** One line: what a connected agent was allowed. */
function agentScopesLine(t: ReturnType<typeof useI18n>["t"], scopes: readonly OAuthScope[]): string {
  if (!scopes.length || scopes.includes("mcp")) return t("portal.agents.scopeAll");
  const short: Record<Exclude<OAuthScope, "mcp">, string> = {
    "learn:read": t("portal.agents.scopeShort.learnRead"),
    "learn:write": t("portal.agents.scopeShort.learnWrite"),
    messages: t("portal.agents.scopeShort.messages"),
    purchase: t("portal.agents.scopeShort.purchase"),
    voice: t("portal.agents.scopeShort.voice"),
  };
  return t("portal.agents.scopeSome", { list: scopes.map((s) => short[s as Exclude<OAuthScope, "mcp">]).join(", ") });
}

/**
 * Own AI agents (Claude, ChatGPT, …) signed in with OAuth: how to connect one, and the ones
 * connected, to disconnect. The agent runs with the person, on their device or account, not in
 * the Academy.
 */
/**
 * The agents connected to the person's account, and how to connect one. While the organisation has
 * switched agents off (`agentsOff`, ADR 0503) nothing connects, so the how-to is left out: the notice
 * above the list says why.
 */
export function ConnectedAgents({ token, agentsOff = false }: { token: string; agentsOff?: boolean }) {
  const { t, date, relative } = useI18n();
  const errorText = useErrorText();
  const [agents, setAgents] = useState<ConnectedAgent[] | null>(null);
  const [mcpUrl, setMcpUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.myAgents(token).then(
      (r) => {
        setAgents(r.agents);
        setMcpUrl(r.mcpUrl);
      },
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function disconnect(agent: ConnectedAgent) {
    if (!(await askConfirm(t("portal.agents.disconnectConfirm", { name: agent.name })))) return;
    try {
      await api.disconnectAgent(token, agent.clientId);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("portal.agents.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("portal.agents.intro")}</p>
      </div>
      {/* The how-to folded: open while no agent is connected yet, shut once one is. */}
      {mcpUrl && agents && !agentsOff && (
        <Fold title={t("portal.agents.howTitle")} meta={t("portal.agents.howMeta")} defaultOpen={agents.length === 0}>
          <div className="space-y-1">
            <p className="text-sm text-slate-600 dark:text-slate-300">{t("portal.agents.address")}</p>
            <CopyBox value={mcpUrl} label={t("portal.agents.address")} />
          </div>
          <Steps
            steps={[
              { text: t("portal.agents.howClaude") },
              { text: t("portal.agents.howChatGpt") },
              { text: t("portal.agents.howClaudeCode"), values: [`claude mcp add --transport http academy ${mcpUrl}`] },
              {
                text: t("portal.agents.howCodex"),
                values: [`codex mcp add academy --url ${mcpUrl}`, "codex mcp login academy"],
              },
              { text: t("portal.agents.howConsent") },
            ]}
          />
        </Fold>
      )}
      <ErrorText error={error} />
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <h3 className="text-sm font-semibold">{t("portal.agents.connected")}</h3>
        {agents && agents.length === 0 && <p className="mt-1 text-sm text-slate-500">{t("portal.agents.none")}</p>}
        {agents && agents.length > 0 && (
          <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {agents.map((a) => (
              <li key={a.clientId} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{a.name}</p>
                  <p className="text-xs text-slate-500">
                    {t("portal.agents.since", { date: date(a.connectedAt) })} ·{" "}
                    {a.lastUsedAt
                      ? t("account.tokens.lastUsed", { when: relative(a.lastUsedAt) })
                      : t("account.tokens.neverUsed")}
                  </p>
                  <p className="text-xs text-slate-500">{agentScopesLine(t, a.scopes ?? [])}</p>
                </div>
                <Button variant="ghost" onClick={() => void disconnect(a)}>
                  {t("portal.agents.disconnect")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-slate-500">{t("portal.agents.privacy")}</p>
    </Card>
  );
}

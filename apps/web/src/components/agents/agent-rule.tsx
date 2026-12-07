"use client";

import { useEffect, useState } from "react";
import { AGENT_RULES, type AgentRule, type AgentRuleView, type MyAgentRule } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The organisation's rule for its members' AI agents (ADR 0503): allowed, read only or off. */

const RULE_LABEL: Record<AgentRule, MessageKey> = {
  allowed: "admin.agentRule.allowed",
  read_only: "admin.agentRule.readOnly",
  off: "admin.agentRule.off",
};
const RULE_HINT: Record<AgentRule, MessageKey> = {
  allowed: "admin.agentRule.allowedHint",
  read_only: "admin.agentRule.readOnlyHint",
  off: "admin.agentRule.offHint",
};

/** Manage → Security → AI agents: the rule, who changed it last, and changing it. */
export function AgentRulePanel() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const token = session?.token ?? null;
  const [view, setView] = useState<AgentRuleView | null>(null);
  const [rule, setRule] = useState<AgentRule>("allowed");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.agentRule(token).then(
      (v) => {
        if (cancelled) return;
        setView(v);
        setRule(v.rule);
      },
      (e) => !cancelled && setError(errorText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [token, errorText]);

  async function save() {
    if (!token || !view) return;
    // Off ends every member's agent at once, the administrator's own too: asked once more.
    if (rule === "off" && !(await askConfirm(t("admin.agentRule.offConfirm")))) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const next = await api.setAgentRule(token, rule);
      setView(next);
      setRule(next.rule);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.agentRule.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.agentRule.intro")}</p>
      </div>
      {!view && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {view && (
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">{t("admin.agentRule.label")}</legend>
          {AGENT_RULES.map((value) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 hover:border-slate-300 has-[:checked]:border-teal-500 has-[:checked]:bg-teal-50 dark:border-slate-700 dark:has-[:checked]:bg-teal-900/20"
            >
              <input
                type="radio"
                name="agent-rule"
                value={value}
                checked={rule === value}
                onChange={() => {
                  setRule(value);
                  setSaved(false);
                }}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-medium">{t(RULE_LABEL[value])}</span>
                <span className="block text-sm text-slate-500">{t(RULE_HINT[value])}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="text-xs text-slate-500">{t("admin.agentRule.notAffected")}</p>
      {view?.changed && (
        <p className="text-xs text-slate-500">
          {view.changed.byName
            ? t("admin.agentRule.changed", { date: date(view.changed.at), name: view.changed.byName })
            : t("admin.agentRule.changedUnknown", { date: date(view.changed.at) })}
        </p>
      )}
      <ErrorText error={error} />
      {saved && <p className="text-sm text-teal-700 dark:text-teal-300">{t("admin.agentRule.saved")}</p>}
      <div className="flex justify-end">
        <Button disabled={busy || !view || rule === view.rule} onClick={() => void save()}>
          {t("admin.agentRule.save")}
        </Button>
      </div>
    </Card>
  );
}

/** The rule of the organisation the person is signed in to; null for a platform account or while loading. */
export function useMyAgentRule(): MyAgentRule | null {
  const { session } = useAuth();
  const token = session?.token ?? null;
  const [mine, setMine] = useState<MyAgentRule | null>(null);
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.myAgentRule(token).then(
      (r) => !cancelled && setMine(r.organisationRule),
      // Only a notice: without it the page works as before.
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [token]);
  return mine;
}

/**
 * What the person's organisation allows their agents, where it limits them: on "My AI agents" and the
 * consent page. Nothing while agents are allowed.
 */
export function AgentRuleNotice({ rule, where }: { rule: MyAgentRule | null; where: "account" | "consent" }) {
  const { t } = useI18n();
  if (!rule || rule.rule === "allowed") return null;
  const key: MessageKey =
    where === "consent"
      ? rule.rule === "off"
        ? "account.agentRule.consentOff"
        : "account.agentRule.consentReadOnly"
      : rule.rule === "off"
        ? "account.agentRule.off"
        : "account.agentRule.readOnly";
  return (
    <p
      role="status"
      className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-100"
    >
      {t(key, { organisation: rule.organisation })}
    </p>
  );
}

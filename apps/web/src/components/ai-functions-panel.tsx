"use client";

import { useEffect, useMemo, useState } from "react";
import {
  aiFunctionKeys,
  aiSystemCards,
  informServiceNames,
  informVendorNames,
  type AiFunctionKey,
  type AiFunctionRecipientsView,
  type AiSystemCardKey,
  type EvidenceDocumentation,
} from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { Fold } from "@/components/fold";
import { EvidenceConfirmDialog } from "@/components/ai/evidence-confirm-dialog";
import { MoreHelp } from "@/components/more-help";
import { StaffEstimatePanel } from "@/components/staff-estimate-panel";
import { api } from "@/lib/api";
import { forgetFeatures } from "@/lib/features";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Admin → Integrations → AI (ADR 0291): the AI functions that assess people, each on or off for
 * the whole organisation, and a text that informs its people, made from the system cards. Learning
 * evidence is switched on only with the confirmation that its purpose, legal basis and risk
 * classification are documented, and a note on where (ADR 0301).
 */
export function AiFunctionsPanel({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [functions, setFunctions] = useState<Record<AiFunctionKey, boolean> | null>(null);
  const [documentation, setDocumentation] = useState<EvidenceDocumentation | null>(null);
  /** Switching learning evidence on asks for the confirmation first. */
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.aiFunctions(token).then(
      (r) => (setFunctions(r.functions), setDocumentation(r.evidenceDocumentation)),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);

  async function change(key: AiFunctionKey, on: boolean, evidenceDocumented?: { confirmed: true; note: string }) {
    if (key === "evidence" && on && !evidenceDocumented) {
      setError(null);
      setConfirming(true);
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.setAiFunctions(token, { [key]: on }, evidenceDocumented);
      setFunctions(r.functions);
      setDocumentation(r.evidenceDocumentation);
      setConfirming(false);
      forgetFeatures();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <Card className="space-y-3">
        <div>
          <h2 className="font-semibold">{t("aiFunctions.switches.title")}</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-slate-500">{t("aiFunctions.switches.intro")}</p>
          <MoreHelp to="ai-functions/switches" />
        </div>
        {functions &&
          aiFunctionKeys.map((key) => (
            <label key={key} className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={functions[key]}
                disabled={busy}
                onChange={(e) => void change(key, e.target.checked)}
                data-testid={`ai-function-${key}`}
              />
              <span>
                <span className="font-medium">{t(`aiFunctions.switches.${key}` as MessageKey)}</span>{" "}
                <span className="text-slate-500">
                  ({t(functions[key] ? "aiFunctions.switches.on" : "aiFunctions.switches.off")})
                </span>
                <span className="block text-slate-500">{t(`aiFunctions.switches.${key}Hint` as MessageKey)}</span>
                {key === "evidence" && functions.evidence && documentation && (
                  <span className="mt-1 block text-xs text-slate-500" data-testid="evidence-documentation">
                    {t("aiFunctions.evidence.documented", {
                      note: documentation.note,
                      name: documentation.byName ?? t("aiFunctions.evidence.someone"),
                      date: date(documentation.at),
                    })}
                  </span>
                )}
              </span>
            </label>
          ))}
        <EvidenceConfirmDialog
          open={!!functions && confirming && !functions.evidence}
          busy={busy}
          error={error}
          onClose={() => setConfirming(false)}
          onSwitchOn={(note) => change("evidence", true, { confirmed: true, note })}
        />
        <p className="max-w-3xl text-xs text-slate-500">{t("aiFunctions.switches.note")}</p>
        <ErrorText error={error} />
      </Card>
      <StaffEstimatePanel token={token} />
      {functions && <InformEmployees token={token} functions={functions} />}
    </div>
  );
}

/** Whether a card's function is switched off by the organisation's switch of the same name. */
const switchedOff = (key: AiSystemCardKey, functions: Record<AiFunctionKey, boolean>) =>
  (aiFunctionKeys as readonly string[]).includes(key) && !functions[key as AiFunctionKey];

/**
 * A ready text for the organisation's people (AI Act Art. 26(7)), in the portal's language: the
 * functions ticked, what each does, whose AI providers answer, and whom to ask. Nothing is stored;
 * the administrator copies the text and adapts it.
 */
function InformEmployees({ token, functions }: { token: string; functions: Record<AiFunctionKey, boolean> }) {
  const { t, locale } = useI18n();
  // Who runs the platform, from the operator's data (ADR 0269): the code names no operator.
  const operator = useOperator();
  const [picked, setPicked] = useState<Set<AiSystemCardKey>>(
    () => new Set(aiSystemCards.filter((c) => !switchedOff(c.key, functions)).map((c) => c.key)),
  );
  const [contact, setContact] = useState("");
  const [copied, setCopied] = useState(false);
  /** Who receives each function's data here (ADR 0318); null while loading or when it can't be read. */
  const [recipients, setRecipients] = useState<AiFunctionRecipientsView["recipients"] | null>(null);
  useEffect(() => {
    api.aiFunctionRecipients(token).then(
      (r) => setRecipients(r.recipients),
      () => setRecipients(null),
    );
  }, [token]);

  // A function switched off leaves the text; switched on again, it comes back.
  useEffect(() => {
    setPicked((before) => {
      const next = new Set(before);
      for (const key of aiFunctionKeys) {
        if (functions[key]) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }, [functions]);

  const text = useMemo(() => {
    const cards = aiSystemCards.filter((c) => picked.has(c.key));
    const list = (items: string[]) => {
      try {
        return new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
      } catch {
        return items.join(", ");
      }
    };
    // Who receives it (ADR 0318): the providers of the function's tasks and the services connected for it.
    const receivers = (c: (typeof cards)[number]) => {
      if (c.serves === "local") return t("aiFunctions.inform.text.recipientsLocal");
      const r = recipients?.[c.key];
      if (!r) return t("aiFunctions.inform.text.recipientsUnknown");
      const names = [
        ...r.ai.map((v) => (v === "compatible" ? t("aiFunctions.inform.text.ownServer") : informVendorNames[v])),
        ...r.services.map((s) => informServiceNames[s]),
      ];
      return names.length ? list(names) : t("aiFunctions.inform.text.recipientsNone");
    };
    const lines = [
      t("aiFunctions.inform.text.heading"),
      "",
      t("aiFunctions.inform.text.intro"),
      ...cards.flatMap((c) => [
        `- ${t("aiFunctions.inform.text.item", {
          name: t(`aiFunctions.cards.${c.key}.name` as MessageKey),
          does: t(`aiFunctions.cards.${c.key}.does` as MessageKey),
          serves: t(`aiFunctions.serves.${c.serves}` as MessageKey),
        })}`,
        `  ${t("aiFunctions.inform.text.processing", {
          data: list(c.data.map((d) => t(`aiFunctions.inform.data.${d}` as MessageKey))),
          recipients: receivers(c),
        })}`,
      ]),
      "",
      ...(cards.some((c) => c.assesses && c.key !== "adaptive") ? [t("aiFunctions.inform.text.assesses"), ""] : []),
      t("aiFunctions.inform.text.data"),
      t("aiFunctions.inform.text.processor", { company: operator.company ?? operator.product }),
      t("aiFunctions.inform.text.contact", { contact: contact.trim() || t("aiFunctions.inform.text.contactMissing") }),
      t("aiFunctions.inform.text.more"),
    ];
    return lines.join("\n");
  }, [picked, contact, recipients, locale, t, operator]);

  const toggle = (key: AiSystemCardKey, on: boolean) => {
    setCopied(false);
    setPicked((before) => {
      const next = new Set(before);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  return (
    <Fold title={t("aiFunctions.inform.title")} meta={t("aiFunctions.inform.picked", { count: picked.size })}>
      <div>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">{t("aiFunctions.inform.intro")}</p>
        <MoreHelp to="ai-functions/inform-your-employees" />
      </div>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-medium">{t("aiFunctions.inform.include")}</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {aiSystemCards.map((c) => {
            const off = switchedOff(c.key, functions);
            return (
              <label key={c.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={picked.has(c.key)}
                  disabled={off}
                  onChange={(e) => toggle(c.key, e.target.checked)}
                />
                <span className={off ? "text-slate-400" : undefined}>
                  {t(`aiFunctions.cards.${c.key}.name` as MessageKey)}
                  {off && ` (${t("aiFunctions.inform.switchedOff")})`}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <Field label={t("aiFunctions.inform.contact")}>
        <Input
          value={contact}
          maxLength={200}
          placeholder={t("aiFunctions.inform.contactPlaceholder")}
          onChange={(e) => (setContact(e.target.value), setCopied(false))}
        />
      </Field>
      <Field label={t("aiFunctions.inform.textLabel")}>
        <Textarea readOnly rows={14} value={text} data-testid="ai-inform-text" />
      </Field>
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true));
          }}
        >
          {t("aiFunctions.inform.copy")}
        </Button>
        {copied && (
          <span className="text-sm text-emerald-700" role="status">
            {t("aiFunctions.inform.copied")}
          </span>
        )}
      </div>
    </Fold>
  );
}

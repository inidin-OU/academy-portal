"use client";

import { useState } from "react";
import type { EscoMatch } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select } from "./ui";

/**
 * Links one of the organisation's skills to the EU's skill map, ESCO (ADR 0146): the companion then
 * uses the shared vocabulary for gaps and suggestions. Only the search word goes to ESCO.
 */
export function EscoLinker({ token, skills }: { token: string; skills: { id: string; name: string }[] }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [skillId, setSkillId] = useState("");
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<EscoMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  if (!skills.length) return null;
  const search = async () => {
    setError(null);
    setMessage("");
    try {
      setMatches((await api.escoSearch(token, skillId, q, locale)).matches);
    } catch (err) {
      setError(errorText(err));
    }
  };
  const link = async (m: EscoMatch | null) => {
    setError(null);
    try {
      await api.linkEsco(token, skillId, m ? { uri: m.uri, label: m.label } : { uri: null, label: null });
      setMessage(m ? t("development.escoLinked", { label: m.label }) : t("development.escoUnlinked"));
      setMatches(null);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("development.esco")}</h2>
      <p className="text-sm text-slate-500">{t("development.escoHint")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("development.skill")}>
          <Select
            value={skillId}
            onChange={(e) => (
              setSkillId(e.target.value),
              setQ(skills.find((s) => s.id === e.target.value)?.name ?? ""),
              setMatches(null)
            )}
          >
            <option value="">{t("development.chooseSkill")}</option>
            {skills.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("development.escoSearch")}>
          <Input value={q} maxLength={120} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Button
          type="button"
          variant="secondary"
          disabled={!skillId || q.trim().length < 2}
          onClick={() => void search()}
        >
          {t("development.escoFind")}
        </Button>
        {skillId && (
          <Button type="button" variant="ghost" onClick={() => void link(null)}>
            {t("development.escoUnlink")}
          </Button>
        )}
      </div>
      {matches && (
        <ul className="space-y-1 text-sm">
          {!matches.length && <li className="text-slate-500">{t("development.escoNone")}</li>}
          {matches.map((m) => (
            <li key={m.uri} className="flex items-center justify-between gap-3">
              <a href={m.uri} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {m.label}
              </a>
              <Button type="button" variant="secondary" onClick={() => void link(m)}>
                {t("development.escoLink")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          {message}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

"use client";

import { useState } from "react";
import type { KnowledgePersonAccess, PersonView } from "@academy/contracts";
import { Badge, Button, Select } from "@/components/ui";
import { Fold } from "@/components/fold";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Access areas → "What does a person see?": one person's documents and the groups and labels it comes from. */
export function AccessCheck({
  token,
  people,
  onError,
}: {
  token: string;
  people: PersonView[];
  onError: (err: unknown) => void;
}) {
  const { t, dateTime } = useI18n();
  const [person, setPerson] = useState("");
  const [access, setAccess] = useState<KnowledgePersonAccess | null>(null);

  const check = async (userId: string, resolve = false) => {
    setPerson(userId);
    setAccess(null);
    if (!userId) return;
    try {
      setAccess(await api.knowledge.personAccess(token, userId, resolve));
    } catch (err) {
      onError(err);
    }
  };

  const sees = access
    ? t("knowledge.access.sees", { documents: access.documents, asTrainer: access.asTrainer, total: access.total })
    : undefined;
  return (
    <Fold title={t("knowledge.access.checkTitle")} meta={sees} id="access-check" testId="knowledge-access-check">
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label={t("knowledge.access.checkTitle")}
          className="max-w-sm"
          value={person}
          onChange={(e) => void check(e.target.value)}
        >
          <option value="">{t("knowledge.common.choose")}</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.email})
            </option>
          ))}
        </Select>
        {person && (
          <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => void check(person, true)}>
            {t("knowledge.access.resolve")}
          </Button>
        )}
      </div>
      {access && (
        <div className="space-y-2 text-sm">
          <p>{sees}</p>
          <p className="text-xs text-slate-500">
            {access.resolvedAt
              ? t("knowledge.access.resolvedAt", { time: dateTime(access.resolvedAt) })
              : t("knowledge.access.notResolved")}
          </p>
          <ul className="flex flex-wrap gap-2">
            {access.principals.map((p) => (
              <li key={`${p.kind}|${p.system}|${p.externalId}|${p.via}`}>
                <Badge>{`${p.name ?? p.externalId} · ${p.system} · ${t(`knowledge.access.via.${p.via}`)}`}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Fold>
  );
}

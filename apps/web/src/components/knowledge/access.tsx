"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { KnowledgePrincipalView, KnowledgeTrainerScopeView, PersonView, TeamSummary } from "@academy/contracts";
import { Badge, Button, ErrorText, Select } from "@/components/ui";
import { AccessCheck } from "./access-check";
import { Fold, Folds } from "@/components/fold";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const SMALL = "px-2 py-1 text-xs";
const label = (p: { name: string | null; externalId?: string }) => p.name ?? p.externalId ?? "—";

/** Chips with a picker to add one more: teams of a group or label, groups and labels of a trainer. */
function Picker<T extends { id: string }>({
  chosen,
  options,
  name,
  onChange,
  placeholder,
  empty,
}: {
  chosen: T[];
  options: T[];
  name: (o: T) => string;
  onChange: (ids: string[]) => void;
  placeholder: string;
  /** Shown when there is nothing to choose from at all. */
  empty?: ReactNode;
}) {
  const { t } = useI18n();
  const left = options.filter((o) => !chosen.some((c) => c.id === o.id));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chosen.map((c) => (
        <button
          key={c.id}
          type="button"
          className="rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800"
          title={t("knowledge.common.delete")}
          onClick={() => onChange(chosen.filter((x) => x.id !== c.id).map((x) => x.id))}
        >
          {name(c)} ×
        </button>
      ))}
      {!options.length && !chosen.length && empty}
      {left.length > 0 && (
        <Select
          aria-label={placeholder}
          className="w-auto py-1 text-xs"
          value=""
          onChange={(e) => e.target.value && onChange([...chosen.map((c) => c.id), e.target.value])}
        >
          <option value="">{placeholder}</option>
          {left.map((o) => (
            <option key={o.id} value={o.id}>
              {name(o)}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}

/**
 * Access areas (ADR 0020): the groups and labels the sources name, what administrators make of
 * them, what trainers may see beyond their own permissions, and a check of what a person sees.
 */
export function AccessPanel({ token }: { token: string }) {
  const { t, maybe } = useI18n();
  const errorText = useErrorText();
  const [principals, setPrincipals] = useState<KnowledgePrincipalView[] | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [trainers, setTrainers] = useState<KnowledgeTrainerScopeView[]>([]);
  const [people, setPeople] = useState<PersonView[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api.knowledge.principals(token),
      api.teams.list(token),
      api.knowledge.trainers(token),
      api.users(token),
    ]).then(
      ([p, tm, tr, u]) => {
        setPrincipals(p.principals);
        setTeams(tm.teams);
        setTrainers(tr.trainers);
        setPeople(u.users.filter((x) => x.status !== "erased"));
      },
      (err) => setError(errorText(err)),
    );
    // errorText is recreated each render.
  }, [token, errorText]);
  useEffect(load, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      load();
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (!principals)
    return error ? (
      <ErrorText error={error} />
    ) : (
      <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>
    );
  const groups = principals.filter((p) => p.kind !== "label");
  const labels = principals.filter((p) => p.kind === "label");
  const scopeOptions = principals
    .filter((p) => p.kind === "group" || p.kind === "label")
    .map((p) => ({ id: p.id, kind: p.kind, system: p.system, name: label(p) }));

  const row = (p: KnowledgePrincipalView) => (
    <li key={p.id} className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="font-medium">{p.kind === "everyone" ? t("knowledge.access.everyone") : label(p)}</span>{" "}
          <Badge>{maybe(`knowledge.access.systems.${p.system}`) ?? p.system}</Badge>{" "}
          <span className="text-xs text-slate-500">{t("knowledge.topics.documents", { count: p.documents })}</span>
        </span>
        {p.kind === "label" && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={p.accessRelevant}
              onChange={(e) =>
                void run(() => api.knowledge.updatePrincipal(token, p.id, { accessRelevant: e.target.checked }))
              }
            />
            {t("knowledge.access.restricts")}
          </label>
        )}
      </div>
      {p.kind !== "everyone" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>{p.kind === "label" ? t("knowledge.access.clearedTeams") : t("knowledge.access.groupTeams")}</span>
          <Picker
            chosen={p.teams}
            options={teams.map((x) => ({ id: x.id, name: x.name }))}
            name={(x) => x.name}
            placeholder={t("knowledge.access.addTeam")}
            empty={
              <Link href="/admin/teams" className="underline">
                {t("knowledge.access.noTeams")}
              </Link>
            }
            onChange={(teamIds) => void run(() => api.knowledge.updatePrincipal(token, p.id, { teamIds }))}
          />
        </div>
      )}
    </li>
  );

  return (
    <div className="space-y-6" data-testid="knowledge-access">
      <p className="max-w-3xl text-sm text-slate-500">{t("knowledge.access.intro")}</p>
      <ErrorText error={error} />
      {notice && <p className="text-sm text-green-700 dark:text-green-400">{notice}</p>}

      <Folds>
        <Fold
          title={t("knowledge.access.groupsTitle")}
          count={groups.length}
          id="access-groups"
          testId="knowledge-access-groups"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500">{t("knowledge.access.groupsIntro")}</p>
            <Button
              type="button"
              variant="ghost"
              className={SMALL}
              onClick={() =>
                void run(async () =>
                  setNotice(
                    t("knowledge.access.refreshed", { count: (await api.knowledge.refreshPrincipals(token)).queued }),
                  ),
                )
              }
            >
              {t("knowledge.access.refresh")}
            </Button>
          </div>
          {groups.length === 0 ? (
            <p className="text-sm text-slate-500">{t("knowledge.access.noGroups")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">{groups.map(row)}</ul>
          )}
        </Fold>

        <Fold
          title={t("knowledge.access.labelsTitle")}
          count={labels.length}
          id="access-labels"
          testId="knowledge-access-labels"
        >
          <p className="text-sm text-slate-500">{t("knowledge.access.labelsIntro")}</p>
          {labels.length === 0 ? (
            <p className="text-sm text-slate-500">{t("knowledge.access.noLabels")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">{labels.map(row)}</ul>
          )}
        </Fold>

        <Fold
          title={t("knowledge.access.trainersTitle")}
          count={trainers.length}
          id="access-trainers"
          testId="knowledge-access-trainers"
        >
          <p className="text-sm text-slate-500">{t("knowledge.access.trainersIntro")}</p>
          {trainers.length === 0 && <p className="text-sm text-slate-500">{t("knowledge.access.noTrainers")}</p>}
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {trainers.map((tr) => (
              <li key={tr.userId} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{tr.name}</span>{" "}
                    <span className="text-xs text-slate-500">{tr.email}</span>
                  </span>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={tr.all}
                      onChange={(e) =>
                        void run(() =>
                          api.knowledge.setTrainerScope(token, tr.userId, {
                            all: e.target.checked,
                            principalIds: tr.principals.map((p) => p.id),
                          }),
                        )
                      }
                    />
                    {t("knowledge.access.allKnowledge")}
                  </label>
                </div>
                {!tr.all && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{t("knowledge.access.areas")}</span>
                    <Picker
                      chosen={tr.principals.map((p) => ({ ...p, name: p.name ?? "—" }))}
                      options={scopeOptions}
                      name={(x) => x.name}
                      placeholder={t("knowledge.access.addArea")}
                      onChange={(principalIds) =>
                        void run(() => api.knowledge.setTrainerScope(token, tr.userId, { all: false, principalIds }))
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Fold>

        <AccessCheck token={token} people={people} onError={(err) => setError(errorText(err))} />
      </Folds>
    </div>
  );
}

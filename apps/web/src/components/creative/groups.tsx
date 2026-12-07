"use client";
import { useCallback, useEffect, useState } from "react";
import type { CreativeGroup, CreativeMember, CreativeSpace } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Groups of a project in "groups" mode: the trainer names them and puts each participant in one. */
export function CreativeGroups({
  token,
  space,
  members,
  projectId,
  manage,
}: {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  projectId: string;
  manage: boolean;
}) {
  const { t } = useI18n(),
    errorText = useErrorText(),
    client = api.creative(token);
  const [groups, setGroups] = useState<CreativeGroup[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [names, setNames] = useState<string[]>([]),
    [assigned, setAssigned] = useState<Record<string, number>>({}),
    [draftName, setDraftName] = useState("");
  const load = useCallback((g: CreativeGroup[]) => {
    setGroups(g);
    setNames(g.map((x) => x.name));
    setAssigned(Object.fromEntries(g.flatMap((x, i) => x.members.map((m) => [m.memberId, i] as const))));
  }, []);
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .groups(space.id, projectId)
      .then(
        (r) => {
          if (active) load(r.groups);
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, projectId, errorText, load]);
  const people = members.filter((m) => m.status === "active" && m.role === "student");
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      load(
        (
          await client.setGroups(
            space.id,
            projectId,
            names.map((name, i) => ({ name, memberIds: people.filter((p) => assigned[p.id] === i).map((p) => p.id) })),
          )
        ).groups,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const mine = groups.find((g) => g.members.some((m) => members.find((x) => x.me)?.id === m.memberId));
  return (
    <Card className="space-y-3">
      <h3 className="font-semibold">{t("creative.groups.title")}</h3>
      <p className="text-sm text-slate-500">{t("creative.groups.hint")}</p>
      <ErrorText error={error} />
      {!manage && (
        <p className="text-sm">{mine ? t("creative.groups.mine", { name: mine.name }) : t("creative.groups.none")}</p>
      )}
      {!manage && mine && <p className="text-sm text-slate-500">{mine.members.map((m) => m.name).join(", ")}</p>}
      {manage && (
        <>
          <ul className="flex flex-wrap gap-2">
            {names.map((n, i) => (
              <li
                key={i}
                className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm dark:bg-slate-800"
              >
                {n}
                <button
                  type="button"
                  aria-label={t("creative.removeItem")}
                  className="text-slate-500"
                  disabled={busy}
                  onClick={() => {
                    setNames((x) => x.filter((_, j) => j !== i));
                    setAssigned((a) =>
                      Object.fromEntries(
                        Object.entries(a).flatMap(([k, v]) => (v === i ? [] : [[k, v > i ? v - 1 : v]])),
                      ),
                    );
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (draftName.trim() && !names.includes(draftName.trim())) {
                setNames((x) => [...x, draftName.trim()]);
                setDraftName("");
              }
            }}
          >
            <Field label={t("creative.groups.name")}>
              <Input maxLength={120} value={draftName} onChange={(e) => setDraftName(e.target.value)} disabled={busy} />
            </Field>
            <Button variant="secondary" disabled={busy || !draftName.trim()}>
              {t("creative.groups.add")}
            </Button>
          </form>
          {names.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {people.map((p) => (
                <Field key={p.id} label={p.name}>
                  <Select
                    value={assigned[p.id] === undefined ? "" : String(assigned[p.id])}
                    disabled={busy}
                    onChange={(e) =>
                      setAssigned((a) => {
                        const next = { ...a };
                        if (e.target.value === "") delete next[p.id];
                        else next[p.id] = Number(e.target.value);
                        return next;
                      })
                    }
                  >
                    <option value="">{t("creative.groups.noGroup")}</option>
                    {names.map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
          )}
          <Button disabled={busy} onClick={() => void save()}>
            {t("creative.groups.save")}
          </Button>
        </>
      )}
    </Card>
  );
}

"use client";

/** The team's skill matrix. */
import { StaffEstimatePanel } from "../staff-estimate-panel";
import { useEffect, useState } from "react";
import type { JobProfileOptions, SkillMatrix } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { Fold } from "@/components/fold";
import { StaffEstimateNote, GapTable } from "./common";

export function MatrixPanel({
  token,
  me,
  options,
  open,
}: {
  token: string;
  me: string;
  options: JobProfileOptions;
  open: (id: string) => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [data, setData] = useState<SkillMatrix | null>(null),
    [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState(""),
    [team, setTeam] = useState(""),
    [search, setSearch] = useState(""),
    [offset, setOffset] = useState(0);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    const q = new URLSearchParams({ offset: String(offset), limit: "50", search });
    if (profile) q.set("profileId", profile);
    if (team) q.set("teamId", team);
    api.jobProfiles.matrix(token, q.toString()).then(
      (d) => {
        if (live) setData(d);
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [token, profile, team, search, offset, errorText, version]);
  return (
    <div className="space-y-4">
      <ErrorText error={error} />
      <p className="text-sm text-slate-500">{t("development.scopeHint")}</p>
      {data?.canDecideStaffEstimate && <StaffEstimatePanel token={token} changed={() => setVersion((v) => v + 1)} />}
      {data && <StaffEstimateNote state={data.staffEstimate} />}
      <div className="flex flex-wrap gap-3">
        <Field label={t("development.search")}>
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
          />
        </Field>
        <Field label={t("development.profile")}>
          <Select
            value={profile}
            onChange={(e) => {
              setProfile(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">{t("development.all")}</option>
            {options.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("development.teamFilter")}>
          <Select
            value={team}
            onChange={(e) => {
              setTeam(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">{t("development.all")}</option>
            {options.teams.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {data && (
        <>
          <p className="text-sm">{t("development.peopleCount", { count: data.total })}</p>
          {!data.people.length && <p>{t("development.noPeople")}</p>}
          {/* One folded line per person; the gap table inside. */}
          <div className="space-y-2">
            {data.people.map(({ person, profile, skills }) => (
              <Fold
                key={person.userId}
                title={person.name}
                meta={[person.jobTitle, person.department, profile?.name ?? t("development.noProfile")]
                  .filter(Boolean)
                  .join(" · ")}
                aside={profile && !profile.active ? <Badge>{t("development.archived")}</Badge> : undefined}
              >
                <Button variant="secondary" onClick={() => open(person.userId)}>
                  {t("development.open")}
                </Button>
                {!!skills.length && (
                  <GapTable skills={skills} notShown={data.staffEstimate !== "shown" && person.userId !== me} />
                )}
              </Fold>
            ))}
          </div>
          <div className="flex gap-3">
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>
              {t("development.previous")}
            </Button>
            <Button
              variant="secondary"
              disabled={offset + data.people.length >= data.total}
              onClick={() => setOffset(offset + 50)}
            >
              {t("development.next")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

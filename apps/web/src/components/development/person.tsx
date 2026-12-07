"use client";

/** One person's skills against their job profile. */
import { useEffect, useState } from "react";
import type { JobProfileOptions, SkillDevelopment, SkillGap } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";
import { levelKeys, StaffEstimateNote, GapTable } from "./common";

export function PersonPanel({ token, userId, options }: { token: string; userId: string; options: JobProfileOptions }) {
  const { t, date, today } = useI18n(),
    errorText = useErrorText();
  const [data, setData] = useState<SkillDevelopment | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [profileId, setProfileId] = useState(""),
    [selected, setSelected] = useState<SkillGap | null>(null);
  const [level, setLevel] = useState(0),
    [reason, setReason] = useState(""),
    [validUntil, setValidUntil] = useState("");
  const [withdrawId, setWithdrawId] = useState(""),
    [withdrawReason, setWithdrawReason] = useState("");
  const reload = async () => {
    const d = await api.jobProfiles.person(token, userId);
    setData(d);
    setProfileId(d.person.profileId ?? "");
  };
  useEffect(() => {
    let live = true;
    api.jobProfiles.person(token, userId).then(
      (d) => {
        if (live) {
          setData(d);
          setProfileId(d.person.profileId ?? "");
        }
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [token, userId, errorText]);
  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
      setSelected(null);
      setWithdrawId("");
      setWithdrawReason("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (!data) return <ErrorText error={error} />;
  return (
    <div className="space-y-5">
      <ErrorText error={error} />
      <Card className="space-y-3">
        <h2 className="text-xl font-semibold">{data.person.name}</h2>
        <p className="text-sm text-slate-500">
          {[data.person.jobTitle, data.person.department].filter(Boolean).join(" · ")}
        </p>
        <h3 className="font-medium">
          {data.profile?.name ?? t("development.noProfile")}
          {data.profile && !data.profile.active && (
            <span className="ml-2">
              <Badge>{t("development.archived")}</Badge>
            </span>
          )}
        </h3>
        {data.profile && <p className="whitespace-pre-wrap text-sm">{data.profile.description}</p>}
        {data.profile && !data.profile.active && <p className="text-sm">{t("development.archiveHint")}</p>}
        {data.canAssign && (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() =>
                api.jobProfiles.assign(token, userId, {
                  profileId: profileId || null,
                  previousProfileId: data.person.profileId,
                }),
              );
            }}
          >
            <Field label={t("development.profile")}>
              <Select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                <option value="">{t("development.noProfile")}</option>
                {options.profiles
                  .filter((p) => p.active || p.id === data.person.profileId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.active ? "" : " (" + t("development.archived") + ")"}
                    </option>
                  ))}
              </Select>
            </Field>
            <Button disabled={busy || profileId === (data.person.profileId ?? "")}>{t("development.assign")}</Button>
          </form>
        )}
      </Card>
      {!!data.skills.length && (
        <Card className="space-y-3">
          <h2 className="font-semibold">{t("development.comparison")}</h2>
          <p className="text-sm text-slate-500">{t("development.learningHint")}</p>
          <StaffEstimateNote state={data.staffEstimate} />
          <GapTable
            skills={data.skills}
            notShown={data.staffEstimate !== "shown"}
            assess={
              data.canAssess
                ? (s) => {
                    setSelected(s);
                    setLevel(s.level ?? 0);
                    setReason("");
                    setValidUntil("");
                  }
                : undefined
            }
          />
        </Card>
      )}
      <FormDialog
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `${t("development.assess")}: ${selected.name}` : ""}
        dirty={!!reason.trim()}
      >
        <ErrorText error={error} />
        {selected && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() =>
                api.jobProfiles.assess(token, userId, {
                  skillId: selected.skillId,
                  level,
                  reason,
                  validUntil: validUntil || null,
                  previousId: selected.latestId,
                }),
              );
            }}
          >
            <Field label={t("development.actual")}>
              <Select value={level} onChange={(e) => setLevel(Number(e.target.value))}>
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {t(levelKeys[n] ?? levelKeys[0])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("development.reason")}>
              <Textarea required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label={t("development.validUntil")}>
              <Input type="date" min={today()} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button disabled={busy || !reason.trim()}>{t("development.save")}</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
                {t("development.cancel")}
              </Button>
            </div>
          </form>
        )}
      </FormDialog>
      <Fold title={t("development.history")} count={data.history.length}>
        {!data.history.length && <p>{t("development.noHistory")}</p>}
        {data.historyTruncated && <p className="text-sm">{t("development.historyLimit")}</p>}
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {data.history.map((a) => (
            <li className="space-y-2 py-3" key={a.id}>
              <p className="font-medium">
                {options.skills.find((s) => s.id === a.skillId)?.name ?? a.skillId} ·{" "}
                {t(levelKeys[a.level] ?? levelKeys[0])}
              </p>
              <p className="text-sm text-slate-500">
                {date(a.createdAt)} · {a.assessorName ?? t("development.removedReviewer")}
                {a.validUntil && " · " + t("development.validTo", { date: date(a.validUntil) })}
              </p>
              <p className="whitespace-pre-wrap text-sm">{a.reason}</p>
              {a.withdrawnAt ? (
                <p className="text-sm">
                  {t("development.withdrawn")} · {date(a.withdrawnAt)} · {a.withdrawalReason}
                </p>
              ) : (
                data.canAssess && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setWithdrawId(a.id);
                      setWithdrawReason("");
                    }}
                  >
                    {t("development.withdraw")}
                  </Button>
                )
              )}
              {withdrawId === a.id && (
                <FormDialog
                  open
                  onClose={() => setWithdrawId("")}
                  title={t("development.withdraw")}
                  dirty={!!withdrawReason.trim()}
                >
                  <ErrorText error={error} />
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(() => api.jobProfiles.withdraw(token, userId, a.id, withdrawReason));
                    }}
                  >
                    <Field label={t("development.withdrawReason")}>
                      <Textarea
                        required
                        maxLength={1000}
                        value={withdrawReason}
                        onChange={(e) => setWithdrawReason(e.target.value)}
                      />
                    </Field>
                    <div className="flex gap-2">
                      <Button disabled={busy || !withdrawReason.trim()}>{t("development.withdraw")}</Button>
                      <Button type="button" variant="secondary" disabled={busy} onClick={() => setWithdrawId("")}>
                        {t("development.cancel")}
                      </Button>
                    </div>
                  </form>
                </FormDialog>
              )}
            </li>
          ))}
        </ul>
      </Fold>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { MentorProfile, MentorSlot } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { PackageManager } from "@/components/mentoring/packages";
import { useRange } from "@/components/mentoring/sessions";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { PillTabs, useSubTab } from "@/components/tabs";
import { Badge, Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { askConfirm } from "@/components/dialogs";
import { useI18n } from "@/lib/i18n";
import { fromZonedInput, zoneName } from "@/lib/time-zone";
import { useErrorText } from "@/lib/use-error-text";

/** The parts of "Offer my time", kept after the page's tab in the address (#mentor/availability). */
const PARTS = ["profile", "availability", "packages"] as const;
type Part = (typeof PARTS)[number];

/**
 * A mentor's own settings, one part at a time: the profile (edited in a window), the
 * free times, and the packages once there is a profile.
 */
export function MentorSettings() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [part, setPart] = useSubTab<Part>(PARTS);
  const [profile, setProfile] = useState<MentorProfile | null>(null);
  const [slots, setSlots] = useState<MentorSlot[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    api
      .myMentorProfile(session.token)
      .then((r) => {
        setProfile(r.profile);
        setSlots(r.slots);
        setLoaded(true);
      })
      .catch((e) => setError(errorText(e)));
  }, [session, errorText]);
  useEffect(load, [load]);

  if (!session) return null;
  const parts = PARTS.filter((p) => p !== "packages" || profile);
  const shown: Part = parts.includes(part) ? part : "profile";
  return (
    <div className="space-y-4">
      <PillTabs
        label={t("mentoring.tabs.offer")}
        value={shown}
        onChange={setPart}
        tabs={parts.map((id) => ({
          id,
          label: t(`mentoring.parts.${id}`),
          count: id === "availability" ? slots.length : undefined,
        }))}
      />
      <ErrorText error={error} />
      {shown === "profile" && loaded && <ProfilePart profile={profile} onSaved={load} />}
      {shown === "availability" && <AvailabilityPart profile={profile} slots={slots} onChanged={load} />}
      {shown === "packages" && profile && <PackageManager scope="mine" />}
    </div>
  );
}

/** The profile as it shows to learners, and the button that opens it in a window. */
function ProfilePart({ profile, onSaved }: { profile: MentorProfile | null; onSaved: () => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{profile ? t("mentoring.profile") : t("mentoring.profileNew")}</h2>
          {profile?.headline && <p className="text-sm text-slate-500">{profile.headline}</p>}
        </div>
        <Button variant={profile ? "secondary" : "primary"} onClick={() => (setMessage(null), setEditing(true))}>
          {profile ? t("mentoring.editProfile") : t("mentoring.profileNew")}
        </Button>
      </div>
      {profile && (
        <>
          {profile.bio && <p className="line-clamp-3 text-sm text-slate-600 dark:text-slate-400">{profile.bio}</p>}
          {profile.expertise.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {profile.expertise.map((e) => (
                <Badge key={e}>{e}</Badge>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={profile.active ? "green" : "slate"}>
              {profile.active ? t("mentoring.accepting") : t("mentoring.notAccepting")}
            </Badge>
            {profile.requiresPackage && <Badge>{t("mentoring.packages.requireLabel")}</Badge>}
          </div>
        </>
      )}
      {message && <p className="text-sm text-emerald-700 dark:text-emerald-400">{message}</p>}
      {editing && (
        <ProfileDialog
          profile={profile}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setMessage(t("mentoring.profileSaved"));
            onSaved();
          }}
        />
      )}
    </Card>
  );
}

function ProfileDialog({
  profile,
  onClose,
  onSaved,
}: {
  profile: MentorProfile | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [headline, setHeadline] = useState(profile?.headline ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [expertise, setExpertise] = useState(profile?.expertise.join(", ") ?? "");
  const [active, setActive] = useState(profile?.active ?? true);
  const [requiresPackage, setRequiresPackage] = useState(profile?.requiresPackage ?? false);
  const [error, setError] = useState<string | null>(null);
  const dirty =
    headline !== (profile?.headline ?? "") ||
    bio !== (profile?.bio ?? "") ||
    expertise !== (profile?.expertise.join(", ") ?? "");

  async function save() {
    if (!session) return false;
    setError(null);
    try {
      await api.saveMentorProfile(session.token, {
        headline,
        bio,
        expertise: expertise
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        active,
        requiresPackage,
      });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={profile ? t("mentoring.profile") : t("mentoring.profileNew")}
      error={error}
      dirty={dirty}
      submitLabel={t("mentoring.saveProfile")}
      onSubmit={save}
    >
      <Field label={t("mentoring.headline")}>
        <Input
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          placeholder={t("mentoring.headlinePlaceholder")}
        />
      </Field>
      <Field label={t("mentoring.about")}>
        <Textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} />
      </Field>
      <Field label={t("mentoring.expertise")} hint={t("mentoring.expertiseHint")}>
        <Input value={expertise} onChange={(e) => setExpertise(e.target.value)} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          className="accent-brand-600"
        />
        {t("mentoring.accepting")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={requiresPackage}
          onChange={(e) => setRequiresPackage(e.target.checked)}
          className="accent-brand-600"
        />
        {t("mentoring.packages.requireLabel")}
      </label>
    </FormDialog>
  );
}

/** The free times as rows; "Add times" opens a window. */
function AvailabilityPart({
  profile,
  slots,
  onChanged,
}: {
  profile: MentorProfile | null;
  slots: MentorSlot[];
  onChanged: () => void;
}) {
  const { session } = useAuth();
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const range = useRange();
  const [adding, setAdding] = useState(false);
  const [start, setStart] = useState("");
  const [duration, setDuration] = useState("30");
  const [count, setCount] = useState("2");
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;

  async function add() {
    if (!session) return false;
    setError(null);
    try {
      await api.addSlots(session.token, {
        // The wall clock of the viewer's zone (ADR 0535 addendum Z6).
        startsAt: fromZonedInput(start, zone) ?? "",
        durationMinutes: Number(duration),
        count: Number(count),
      });
      onChanged();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{t("mentoring.availability")}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{t("mentoring.availabilityHint")}</p>
        </div>
        <Button variant="secondary" disabled={!profile} onClick={() => (setError(null), setAdding(true))}>
          {t("mentoring.addTimes")}
        </Button>
      </div>
      {!adding && <ErrorText error={error} />}
      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t("mentoring.addTimes")}
        intro={t("mentoring.availabilityHint")}
        error={error}
        submitLabel={t("mentoring.addTimes")}
        submitDisabled={!profile || !start}
        onSubmit={add}
      >
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t("mentoring.starting")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
            <Input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label={t("mentoring.minutes")}>
            <Input
              type="number"
              min={15}
              max={180}
              step={15}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-20"
            />
          </Field>
          <Field label={t("mentoring.count")}>
            <Input
              type="number"
              min={1}
              max={16}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className="w-16"
            />
          </Field>
        </div>
      </FormDialog>
      {!profile && <p className="text-xs text-slate-500">{t("mentoring.saveProfileFirst")}</p>}
      <div data-testid="my-slots">
        <SummaryList empty={t("mentoring.noSlots")} label={t("mentoring.availability")}>
          {slots.map((s) => (
            <SummaryRow
              key={s.id}
              title={range(s.startsAt, s.endsAt)}
              aside={s.booked ? <Badge tone="brand">{t("mentoring.booked")}</Badge> : undefined}
              actions={
                s.booked ? undefined : (
                  <Button
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    onClick={async () => {
                      if (!(await askConfirm(t("mentoring.deleteSlotConfirm", { when: range(s.startsAt, s.endsAt) }))))
                        return;
                      await api.deleteSlot(session.token, s.id).then(onChanged, (e) => setError(errorText(e)));
                    }}
                  >
                    {t("common.remove")}
                  </Button>
                )
              }
            />
          ))}
        </SummaryList>
      </div>
    </Card>
  );
}

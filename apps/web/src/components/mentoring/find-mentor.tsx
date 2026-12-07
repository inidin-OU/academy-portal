"use client";

import { useCallback, useEffect, useState } from "react";
import type { Booking, MentorListing, MentorSlot, PriceVat } from "@academy/contracts";
import { Avatar } from "@/components/avatar";
import { FormDialog } from "@/components/form-dialog";
import { PackageOffers } from "@/components/mentoring/packages";
import { useRange } from "@/components/mentoring/sessions";
import { ReportButton } from "@/components/report-content";
import { ListToolbar, matches } from "@/components/summary-list";
import { Badge, Button, Card, ErrorText, Field, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * "Find a mentor": the mentors with a search and a topic filter above them. A free time opens the
 * booking in a window; packages are bought on the mentor's card, as before.
 */
export function FindMentor({ onBooked, onOffer }: { onBooked: (booking: Booking) => void; onOffer?: () => void }) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const range = useRange();
  const [mentors, setMentors] = useState<MentorListing[] | null>(null);
  const [vat, setVat] = useState<PriceVat | undefined>(undefined);
  const [picked, setPicked] = useState<{ mentor: MentorListing; slot: MentorSlot } | null>(null);
  const [topic, setTopic] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const load = useCallback(() => {
    if (session)
      api
        .mentors(session.token)
        .then((r) => {
          setMentors(r.mentors);
          setVat(r.vat);
        })
        .catch((e) => setError(errorText(e)));
  }, [session, errorText]);
  useEffect(load, [load]);

  if (!session) return null;
  if (mentors === null)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (mentors.length === 0)
    return (
      <Card className="space-y-3">
        <p className="text-sm text-slate-500">{t("mentoring.noMentors")}</p>
        {onOffer && (
          <div className="space-y-2">
            <p className="text-sm text-slate-500">{t("mentoring.noMentorsTeacherHint")}</p>
            <Button variant="secondary" onClick={onOffer}>
              {t("mentoring.tabs.offer")}
            </Button>
          </div>
        )}
      </Card>
    );
  const all = [...new Set(mentors.flatMap((m) => m.expertise))].sort((x, y) => x.localeCompare(y));
  const shown = mentors.filter(
    (m) => (!area || m.expertise.includes(area)) && matches(search, m.name, m.headline, m.bio, m.expertise.join(" ")),
  );
  return (
    <div className="space-y-4">
      <ErrorText error={error} />
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchLabel={t("mentoring.filter.search")}
        count={mentors.length}
        shown={shown.length}
        filters={
          all.length > 0 && (
            <Select
              value={area}
              onChange={(e) => setArea(e.target.value)}
              aria-label={t("mentoring.filter.topic")}
              className="!w-auto"
            >
              <option value="">{t("mentoring.filter.allTopics")}</option>
              {all.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
          )
        }
      />
      {shown.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500 dark:border-slate-800">
          {t("mentoring.filter.noMatch")}
        </p>
      )}
      {/* Booking happens in a window, not in a card above the list. */}
      {picked && (
        <FormDialog
          open
          onClose={() => setPicked(null)}
          title={t("mentoring.bookTitle", {
            name: picked.mentor.name,
            time: range(picked.slot.startsAt, picked.slot.endsAt),
          })}
          dirty={!!topic.trim()}
        >
          <ErrorText error={error} />
          <Field label={t("mentoring.topicLabel")}>
            <Textarea
              rows={3}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t("mentoring.topicPlaceholder")}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPicked(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              disabled={!topic.trim()}
              onClick={async () => {
                setError(null);
                try {
                  const { booking } = await api.book(session.token, picked.slot.id, topic.trim());
                  setPicked(null);
                  setTopic("");
                  onBooked(booking);
                } catch (e) {
                  setError(errorText(e));
                  load();
                }
              }}
            >
              {t("mentoring.confirm")}
            </Button>
          </div>
        </FormDialog>
      )}
      <div className="grid gap-4 md:grid-cols-2" data-testid="mentor-list">
        {shown.map((m) => (
          <Card key={m.userId} className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar name={m.name} url={m.avatarUrl} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium">{m.name}</h2>
                  {m.match.covers.length > 0 && <Badge tone="green">{t("mentoring.matches")}</Badge>}
                </div>
                {m.headline && <p className="text-sm text-slate-500">{m.headline}</p>}
              </div>
            </div>
            {m.bio && <p className="line-clamp-3 text-sm text-slate-600 dark:text-slate-400">{m.bio}</p>}
            {m.userId !== session?.user.id && <ReportButton kind="mentor_profile" id={m.userId} label={m.name} />}
            {m.expertise.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {m.expertise.map((e) => (
                  <Badge key={e} tone={m.match.covers.includes(e) ? "brand" : "slate"}>
                    {e}
                  </Badge>
                ))}
              </div>
            )}
            {m.match.covers.length > 0 && (
              <p className="text-xs text-slate-500">
                {t("mentoring.canHelpWith", { topics: m.match.covers.join(", ") })}
              </p>
            )}
            {m.packages.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {t("mentoring.packages.offers")}
                </h3>
                <PackageOffers packages={m.packages} vat={vat} onError={setError} />
              </div>
            )}
            {m.requiresPackage && (
              <p className="text-xs text-slate-500">
                {m.credits > 0
                  ? t("mentoring.packages.youHold", { count: m.credits })
                  : t("mentoring.packages.requiredHint")}
              </p>
            )}
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t("mentoring.freeTimes")}
              </h3>
              {m.freeSlots.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {m.freeSlots.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={m.requiresPackage && m.credits === 0}
                      onClick={() => setPicked({ mentor: m, slot: s })}
                      className="rounded-md border border-slate-200 px-2 py-1 text-xs hover:border-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:bg-brand-700/20"
                    >
                      {dateTime(s.startsAt)}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">{t("mentoring.noFreeTimes")}</p>
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

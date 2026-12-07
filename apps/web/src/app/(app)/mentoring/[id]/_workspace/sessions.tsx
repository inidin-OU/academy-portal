"use client";
/**
 * The appointments area of a mentoring workspace: booking a free time of the mentor, packages, and the list of the
 * two people's appointments. Its own part because it holds its own booking state.
 */
import { useState } from "react";
import type { MentoringWorkspace } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText, Field, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { PackageOffers, PurchaseList } from "@/components/mentoring/packages";
import { SessionList, useRange } from "@/components/mentoring/sessions";
import { Panel } from "./panel";

/** Book the next appointment from the mentor's free times; all appointments of the two below. */
export function Sessions({ workspace: w, onChange }: { workspace: MentoringWorkspace; onChange: () => void }) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const range = useRange();
  const [slotId, setSlotId] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  const picked = w.freeSlots.find((s) => s.id === slotId);
  // A mentor who asks for packages: booking takes an appointment from one.
  const blocked = w.requiresPackage && (w.credits?.remaining ?? 0) === 0;

  return (
    <div className="space-y-4">
      {w.status === "active" && (
        <Panel title={t("mentoring.workspace.bookTitle")}>
          <ErrorText error={error} />
          {blocked ? (
            <p className="text-sm text-[#5b6b84]">
              {w.role === "mentor" ? t("mentoring.packages.blockedMentor") : t("mentoring.packages.blocked")}
            </p>
          ) : w.freeSlots.length ? (
            <div className="space-y-3">
              <p className="text-sm text-[#5b6b84]">{t("mentoring.workspace.bookHint", { name: w.mentor.name })}</p>
              <div role="group" aria-label={t("mentoring.freeTimes")} className="flex flex-wrap gap-2">
                {w.freeSlots.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={slotId === s.id}
                    onClick={() => (setError(null), setTopic(""), setSlotId(s.id))}
                    className={`min-h-10 rounded-lg border px-3 text-sm transition ${
                      slotId === s.id
                        ? "border-teal-500 bg-teal-50 font-semibold text-teal-800"
                        : "border-[#e1e8f3] bg-white hover:border-teal-500"
                    }`}
                  >
                    {dateTime(s.startsAt)}
                  </button>
                ))}
              </div>
              {/* A chosen time is booked in a window with its topic. */}
              <FormDialog
                open={!!picked}
                onClose={() => setSlotId(null)}
                title={picked ? range(picked.startsAt, picked.endsAt) : ""}
                intro={t("mentoring.workspace.bookHint", { name: w.mentor.name })}
                submitLabel={t("mentoring.confirm")}
                submitDisabled={!topic.trim()}
                busy={busy}
                error={error}
                dirty={!!topic.trim()}
                onSubmit={async () => {
                  if (!picked) return false;
                  setBusy(true);
                  setError(null);
                  try {
                    await api.bookInWorkspace(session.token, w.id, { slotId: picked.id, topic: topic.trim() });
                    setSlotId(null);
                    setTopic("");
                    onChange();
                    return true;
                  } catch (err) {
                    setError(errorText(err));
                    onChange();
                    return false;
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Field label={t("mentoring.topicLabel")}>
                  <Textarea
                    rows={3}
                    maxLength={500}
                    required
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={t("mentoring.topicPlaceholder")}
                    autoFocus
                  />
                </Field>
              </FormDialog>
            </div>
          ) : (
            <p className="text-sm text-[#5b6b84]">
              {w.role === "mentor"
                ? t("mentoring.workspace.noFreeMentor")
                : t("mentoring.workspace.noFree", { name: w.mentor.name })}
            </p>
          )}
        </Panel>
      )}
      {(w.purchases.length > 0 || (w.role === "mentee" && w.packages.length > 0 && w.status === "active")) && (
        <Panel title={t("mentoring.packages.panelTitle")}>
          <div className="space-y-3">
            <PurchaseList purchases={w.purchases} />
            {w.role === "mentee" && w.status === "active" && (
              <PackageOffers packages={w.packages} vat={w.vat} onError={setError} />
            )}
          </div>
        </Panel>
      )}
      <SessionList bookings={w.bookings} onChange={onChange} empty={t("mentoring.workspace.noSessions")} />
    </div>
  );
}

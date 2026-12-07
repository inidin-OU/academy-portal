"use client";

import { useState } from "react";
import type { CreativeMember, CreativeVersionSharing } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { fromZonedInput, toZonedInput, zoneName } from "@/lib/time-zone";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Who sees a saved version: one line with the room's access and how many people have their own,
 * and the button that opens the sharing in a window (no forms in the page).
 */
export function VersionSharing({
  value,
  members,
  disabled,
  save,
}: {
  value: CreativeVersionSharing;
  members: CreativeMember[];
  disabled: boolean;
  /** Throws on an error, which then shows in the window. */
  save: (v: CreativeVersionSharing) => Promise<void>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const room = value.spaceRead
    ? t(value.spaceComment ? "creative.reviews.roomComment" : "creative.reviews.roomRead")
    : t("creative.artifacts.restricted");
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h3 className="font-semibold">{t("creative.reviews.sharing")}</h3>
        <p className="text-sm text-slate-500">
          {room} · {t("creative.reviews.sharedWith", { count: value.members.length })}
        </p>
      </div>
      <Button variant="secondary" disabled={disabled} onClick={() => setOpen(true)}>
        {t("creative.reviews.sharing")}
      </Button>
      {open && <SharingDialog value={value} members={members} save={save} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function SharingDialog({
  value,
  members,
  save,
  onClose,
}: {
  value: CreativeVersionSharing;
  members: CreativeMember[];
  save: (v: CreativeVersionSharing) => Promise<void>;
  onClose: () => void;
}) {
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const [state, setState] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const people = members.filter(
    (m) => m.status === "active" && !m.me && ["owner", "trainer", "student", "viewer"].includes(m.role),
  );
  async function submit() {
    setError(null);
    try {
      await save(state);
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t("creative.reviews.sharing")}
      intro={t("creative.reviews.sharingHint")}
      error={error}
      dirty={state !== value}
      submitLabel={t("creative.artifacts.saveSharing")}
      onSubmit={submit}
    >
      <Field label={t("creative.artifacts.audience")}>
        <Select
          value={state.spaceRead ? (state.spaceComment ? "comment" : "read") : "none"}
          onChange={(e) =>
            setState((s) => ({
              ...s,
              spaceRead: e.target.value !== "none",
              spaceComment: e.target.value === "comment",
              spaceDerive: e.target.value !== "none" && s.spaceDerive,
            }))
          }
        >
          <option value="none">{t("creative.artifacts.restricted")}</option>
          <option value="read">{t("creative.reviews.roomRead")}</option>
          <option value="comment">{t("creative.reviews.roomComment")}</option>
        </Select>
      </Field>
      {state.spaceRead && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={state.spaceDerive}
            onChange={(e) => setState((s) => ({ ...s, spaceDerive: e.target.checked }))}
          />
          <span>
            {t("creative.variants.allow")}
            <span className="mt-1 block text-xs text-slate-500">{t("creative.variants.allowHint")}</span>
          </span>
        </label>
      )}
      <Fold title={t("creative.artifacts.individual")} count={state.members.length}>
        <div className="space-y-4">
          {people.map((m) => {
            const grant = state.members.find((g) => g.memberId === m.id);
            return (
              <div key={m.id} className="grid gap-3 sm:grid-cols-2">
                <Field label={m.name}>
                  <Select
                    value={grant ? (grant.comment ? "comment" : "read") : "none"}
                    onChange={(e) =>
                      setState((s) => ({
                        ...s,
                        members: [
                          ...s.members.filter((g) => g.memberId !== m.id),
                          ...(e.target.value === "none"
                            ? []
                            : [
                                {
                                  memberId: m.id,
                                  comment: e.target.value === "comment",
                                  derive: grant?.derive ?? false,
                                  expiresAt: grant?.expiresAt ?? null,
                                },
                              ]),
                        ],
                      }))
                    }
                  >
                    <option value="none">{t("creative.artifacts.noGrant")}</option>
                    <option value="read">{t("creative.artifacts.view")}</option>
                    {m.role !== "viewer" && <option value="comment">{t("creative.reviews.canComment")}</option>}
                  </Select>
                </Field>
                {grant && m.role !== "viewer" && (
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={grant.derive}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          members: s.members.map((g) => (g.memberId === m.id ? { ...g, derive: e.target.checked } : g)),
                        }))
                      }
                    />
                    <span>
                      {t("creative.variants.allow")}
                      <span className="mt-1 block text-xs text-slate-500">{t("creative.variants.allowHint")}</span>
                    </span>
                  </label>
                )}
                {grant && (
                  <Field label={t("creative.reviews.expires")} hint={t("common.zoneOfInput", { zone: zoneName(zone) })}>
                    <Input
                      type="datetime-local"
                      value={toZonedInput(grant.expiresAt, zone)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setState((s) => ({
                          ...s,
                          members: s.members.map((g) =>
                            g.memberId === m.id ? { ...g, expiresAt: fromZonedInput(val, zone) } : g,
                          ),
                        }));
                      }}
                    />
                  </Field>
                )}
              </div>
            );
          })}
        </div>
      </Fold>
    </FormDialog>
  );
}

"use client";
import { useEffect, useState } from "react";
import type { PostalAddress } from "@academy/contracts";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";
import { RowNotice, SettingRow } from "@/components/account/setting-row";

const EMPTY: PostalAddress = { name: "", line1: "", line2: "", postalCode: "", city: "", country: "DE" };
type Read = { at: string; purpose: string; organisation: string | null; reader: string | null };

const oneLine = (a: PostalAddress) =>
  [a.name, a.line1, a.line2, `${a.postalCode} ${a.city}`.trim(), a.country].filter(Boolean).join(", ");

/**
 * My postal address, kept sealed (ADR 0086), as one row: the address (or that none is set), the note
 * on who reads it, and "Edit" opening the form in a window. The trainers of my class read it only to
 * send me a material kit, and every read is listed under the row.
 */
export function AddressRow({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [saved, setSaved] = useState<PostalAddress | null>(null);
  const [draft, setDraft] = useState<PostalAddress>(EMPTY);
  const [reads, setReads] = useState<Read[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([api.address(token).get(), api.address(token).reads()]).then(
      ([a, r]) => {
        if (!live) return;
        setSaved(a.address);
        setReads(r.reads);
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [token, errorText]);

  const edit = () => {
    setDraft(saved ?? EMPTY);
    setError(null);
    setNotice(null);
    setEditing(true);
  };
  const save = async () => {
    setError(null);
    try {
      setSaved((await api.address(token).save(draft)).address);
      setNotice(t("account.address.saved"));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  const remove = async () => {
    if (!(await askConfirm(t("account.address.removeConfirm")))) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.address(token).remove();
      setSaved(null);
      setNotice(t("account.address.removed"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const field = (key: keyof PostalAddress) => ({
    value: draft[key],
    onChange: (e: { target: { value: string } }) => setDraft((a) => ({ ...a, [key]: e.target.value })),
  });
  const dirty = (Object.keys(EMPTY) as (keyof PostalAddress)[]).some((k) => draft[k] !== (saved ?? EMPTY)[k]);

  return (
    <div id="address" className="scroll-mt-20">
      <SettingRow
        label={t("account.address.title")}
        value={
          <>
            <span className="block">{saved ? oneLine(saved) : t("account.address.none")}</span>
            {/* Stored encrypted, read by the trainers only to send a kit: always next to the address. */}
            <span className="mt-0.5 block text-xs text-slate-500">{t("account.address.hint")}</span>
          </>
        }
        action={
          <>
            <Button variant="secondary" onClick={edit} disabled={busy}>
              {t("common.edit")}
            </Button>
            {saved && (
              <Button variant="ghost" onClick={() => void remove()} disabled={busy}>
                {t("account.address.remove")}
              </Button>
            )}
          </>
        }
      />
      {!editing && <ErrorText error={error} />}
      {notice && <RowNotice>{notice}</RowNotice>}
      {reads.length > 0 && (
        <div className="pb-3">
          <Fold title={t("account.address.reads", { n: reads.length })} count={reads.length}>
            <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
              {reads.map((r, i) => (
                <li key={i}>
                  {dateTime(r.at)} · {r.reader ?? "–"}
                  {r.organisation ? ` (${r.organisation})` : ""} ·{" "}
                  {t(`account.address.purposes.${r.purpose as "kit_packing" | "kit_export"}`)}
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      )}
      <FormDialog
        open={editing}
        onClose={() => setEditing(false)}
        size="lg"
        title={t("account.address.title")}
        intro={t("account.address.hint")}
        onSubmit={save}
        submitLabel={t("account.address.save")}
        error={error}
        dirty={dirty}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("account.address.name")}>
            <Input required maxLength={200} autoComplete="name" {...field("name")} />
          </Field>
          <Field label={t("account.address.line1")}>
            <Input required maxLength={200} autoComplete="address-line1" {...field("line1")} />
          </Field>
          <Field label={t("account.address.line2")}>
            <Input maxLength={200} autoComplete="address-line2" {...field("line2")} />
          </Field>
          <Field label={t("account.address.postalCode")}>
            <Input required maxLength={20} autoComplete="postal-code" {...field("postalCode")} />
          </Field>
          <Field label={t("account.address.city")}>
            <Input required maxLength={120} autoComplete="address-level2" {...field("city")} />
          </Field>
          <Field label={t("account.address.country")}>
            <Input required minLength={2} maxLength={2} autoComplete="country" {...field("country")} />
          </Field>
        </div>
      </FormDialog>
    </div>
  );
}

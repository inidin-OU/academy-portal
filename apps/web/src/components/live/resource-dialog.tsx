"use client";

import { useState } from "react";
import type { LiveResource, SaveLiveResource } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Field, Input, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";

const fresh = (): SaveLiveResource => ({ kind: "room", name: "", location: "", capacity: null, active: true });
const formOf = (r: LiveResource | null): SaveLiveResource =>
  r ? { kind: r.kind, name: r.name, location: r.location, capacity: r.capacity, active: r.active } : fresh();

/**
 * A room or an equipment item, new or to change, in a window (no form in the page).
 * `resource` null: a new one. It closes on saving and tells the page through `onSaved`.
 */
export function ResourceDialog({
  token,
  resource,
  onClose,
  onSaved,
}: {
  token: string;
  resource: LiveResource | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(() => formOf(resource));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<SaveLiveResource>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };
  const save = async () => {
    setError(null);
    try {
      await api.saveLiveResource(token, resource?.id ?? null, form);
      onSaved();
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      title={t(resource ? "logistics.editResource" : "logistics.newResource")}
      onSubmit={save}
      submitLabel={t("logistics.save")}
      submitDisabled={!form.name.trim()}
      error={error}
      dirty={dirty}
    >
      <Field label={t("logistics.name")}>
        <Input required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label={t("logistics.kind")}>
        <Select value={form.kind} onChange={(e) => set({ kind: e.target.value as "room" | "equipment" })}>
          <option value="room">{t("logistics.room")}</option>
          <option value="equipment">{t("logistics.equipment")}</option>
        </Select>
      </Field>
      <Field label={t("logistics.location")}>
        <Input maxLength={500} value={form.location} onChange={(e) => set({ location: e.target.value })} />
      </Field>
      <Field label={t("logistics.capacity")}>
        <Input
          type="number"
          min={1}
          max={100000}
          value={form.capacity ?? ""}
          onChange={(e) => set({ capacity: e.target.value ? Number(e.target.value) : null })}
        />
      </Field>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
        {t("logistics.active")}
      </label>
    </FormDialog>
  );
}

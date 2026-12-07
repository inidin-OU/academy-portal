"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MyClassDetail } from "@academy/contracts";
import { Avatar } from "@/components/avatar";
import { Button, Field, Input } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * "Start a study group": a button, and a window to name the group and pick people from the class;
 * they join it straight away (the form no longer sits beside the page). Nothing
 * while the class has nobody else.
 */
export function StudyGroup({ cls }: { cls: MyClassDetail }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const dialog = useDialog();
  const others = [...cls.learners, ...cls.teachers].filter((p) => !p.me);
  const initialName = t("portal.classes.group.defaultName", { name: cls.name });
  const [name, setName] = useState(initialName);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  if (!others.length) return null;

  async function create() {
    if (!session) return false;
    setError(null);
    try {
      const { hub } = await api.createHub(session.token, {
        name: name.trim(),
        description: t("portal.classes.group.description", { name: cls.name }),
      });
      for (const userId of picked) await api.addHubMemberById(session.token, hub.id, userId, "editor");
      router.push(`/hubs/${hub.id}`);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => dialog.show()}>
        {t("portal.classes.group.title")}
      </Button>
      <FormDialog
        {...dialog.props}
        title={t("portal.classes.group.title")}
        intro={t("portal.classes.group.hint")}
        onSubmit={create}
        submitLabel={t("portal.classes.group.create", { count: picked.length })}
        submitDisabled={!picked.length || name.trim().length < 2}
        error={error}
        dirty={picked.length > 0 || name !== initialName}
      >
        <Field label={t("portal.classes.group.name")}>
          <Input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t("portal.classes.group.who")}</legend>
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {others.map((p) => (
              <li key={p.userId}>
                <label className="flex items-center gap-2 rounded-lg px-1 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input type="checkbox" checked={picked.includes(p.userId)} onChange={() => toggle(p.userId)} />
                  <Avatar name={p.name} url={p.avatarUrl} size="sm" />
                  <span className="min-w-0 truncate">{p.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </FormDialog>
    </>
  );
}

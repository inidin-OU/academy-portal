"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { labLanguageNames, labLanguages, type CollabDocKind, type HubRole, type LabLanguage } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Field, Input, Select } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";

/** "New document": a document, whiteboard or code, made in a window and opened right away. */
export function NewDocButton({ token, hubId }: { token: string; hubId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const dialog = useDialog();
  const [kind, setKind] = useState<CollabDocKind>("doc");
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState<LabLanguage>("python");
  const [error, setError] = useState<string | null>(null);
  async function create() {
    setError(null);
    try {
      const { doc } = await api.createDoc(token, hubId, { kind, title, ...(kind === "code" ? { language } : {}) });
      router.push(`/hubs/${hubId}/docs/${doc.id}`);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }
  return (
    <>
      <Button type="button" onClick={() => dialog.show()}>
        {t("hubs.newDoc")}
      </Button>
      <FormDialog
        {...dialog.props}
        title={t("hubs.newDoc")}
        onSubmit={create}
        submitLabel={t("common.create")}
        submitDisabled={!title.trim()}
        error={error}
        dirty={!!title.trim()}
      >
        <Field label={t("hubs.type")}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as CollabDocKind)}>
            <option value="doc">{t("hubs.kinds.doc")}</option>
            <option value="board">{t("hubs.kinds.board")}</option>
            <option value="code">{t("hubs.kinds.code")}</option>
          </Select>
        </Field>
        {kind === "code" && (
          <Field label={t("hubs.language")}>
            <Select value={language} onChange={(e) => setLanguage(e.target.value as LabLanguage)}>
              {labLanguages.map((l) => (
                <option key={l} value={l}>
                  {labLanguageNames[l]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t("hubs.itemTitle")}>
          <Input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t(`hubs.titlePlaceholders.${kind}`)}
          />
        </Field>
      </FormDialog>
    </>
  );
}

/** "Add member": someone by email with what they can do, in a window (owners only). */
export function AddMemberButton({ token, hubId, onAdded }: { token: string; hubId: string; onAdded: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<HubRole, "owner">>("editor");
  const [error, setError] = useState<string | null>(null);
  async function add() {
    setError(null);
    try {
      await api.addHubMember(token, hubId, email, role);
      setEmail("");
      onAdded();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => dialog.show()}>
        {t("hubs.addMember")}
      </Button>
      <FormDialog
        {...dialog.props}
        size="sm"
        title={t("hubs.addMember")}
        onSubmit={add}
        submitLabel={t("common.add")}
        submitDisabled={!email.trim()}
        error={error}
        dirty={!!email.trim()}
      >
        <Field label={t("hubs.addByEmail")}>
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("hubs.emailPlaceholder")}
          />
        </Field>
        <Field label={t("hubs.role")}>
          <Select value={role} onChange={(e) => setRole(e.target.value as "editor" | "viewer")}>
            <option value="editor">{t("hubs.roles.editor")}</option>
            <option value="viewer">{t("hubs.roles.viewer")}</option>
          </Select>
        </Field>
      </FormDialog>
    </>
  );
}

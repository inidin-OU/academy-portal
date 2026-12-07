"use client";

/** The small editors of a piece of work: a draft's name and text, and its sharing. */
import { useState } from "react";
import type { CreativeArtifactDetail, CreativeMember, CreativeShareRole } from "@academy/contracts";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export function DraftEditor({
  data,
  busy,
  onDirty,
  onSave,
}: {
  data: CreativeArtifactDetail;
  busy: boolean;
  onDirty: (v: boolean) => void;
  onSave: (v: { title: string; content: Record<string, unknown> }) => Promise<void>;
}) {
  const { t } = useI18n(),
    a = data.artifact;
  const [title, setTitle] = useState(a.title),
    [value, setValue] = useState(String(data.content.text ?? data.content.url ?? ""));
  const edit = (nextTitle: string, nextValue: string) => {
    setTitle(nextTitle);
    setValue(nextValue);
    onDirty(nextTitle !== a.title || nextValue !== String(data.content.text ?? data.content.url ?? ""));
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({
          title,
          content: a.kind === "document" ? { text: value } : a.kind === "link" ? { url: value } : {},
        });
      }}
    >
      <Field label={t("creative.artifacts.name")}>
        <Input
          required
          value={title}
          maxLength={200}
          disabled={!a.editable || busy}
          onChange={(e) => edit(e.target.value, value)}
        />
      </Field>
      {a.kind === "document" && (
        <Field label={t("creative.artifacts.text")}>
          <Textarea
            className="min-h-64"
            value={value}
            maxLength={1_000_000}
            readOnly={!a.editable}
            disabled={busy}
            onChange={(e) => edit(title, e.target.value)}
          />
        </Field>
      )}
      {a.kind === "link" && (
        <Field label={t("creative.artifacts.url")}>
          <Input
            type="url"
            required
            value={value}
            readOnly={!a.editable}
            disabled={busy}
            onChange={(e) => edit(title, e.target.value)}
          />
        </Field>
      )}
      {a.kind === "link" && /^https?:\/\//.test(String(data.content.url)) && (
        <a
          className="inline-block text-sm font-medium text-brand-600"
          href={String(data.content.url)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("creative.artifacts.openLink")} ↗
        </a>
      )}
      {a.editable && <Button disabled={busy || !title.trim()}>{t("creative.save")}</Button>}
    </form>
  );
}

export function SharingEditor({
  data,
  members,
  disabled,
  save,
}: {
  data: CreativeArtifactDetail;
  members: CreativeMember[];
  disabled: boolean;
  save: (body: {
    visibility: "private" | "space";
    spaceRole: CreativeShareRole;
    members: { memberId: string; role: CreativeShareRole }[];
  }) => Promise<void>;
}) {
  const { t } = useI18n();
  const [visibility, setVisibility] = useState(data.artifact.visibility),
    [spaceRole, setSpaceRole] = useState(data.artifact.spaceRole);
  const [shares, setShares] = useState<Record<string, CreativeShareRole>>(
    Object.fromEntries(data.shares.map((s) => [s.memberId, s.role])),
  );
  const people = members.filter(
    (m) => !m.me && m.status === "active" && ["owner", "trainer", "student", "viewer"].includes(m.role),
  );
  return (
    <Card className="space-y-3">
      <h3 className="font-semibold">{t("creative.artifacts.sharing")}</h3>
      <p className="text-sm text-slate-500">{t("creative.artifacts.sharingHint")}</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            visibility,
            spaceRole,
            members: Object.entries(shares).map(([memberId, role]) => ({ memberId, role })),
          });
        }}
      >
        <Field label={t("creative.artifacts.audience")}>
          <Select
            disabled={disabled}
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as typeof visibility)}
          >
            <option value="private">{t("creative.artifacts.restricted")}</option>
            <option value="space">{t("creative.artifacts.space")}</option>
          </Select>
        </Field>
        {visibility === "space" && (
          <Field label={t("creative.artifacts.spaceRole")}>
            <Select
              disabled={disabled}
              value={spaceRole}
              onChange={(e) => setSpaceRole(e.target.value as CreativeShareRole)}
            >
              <option value="viewer">{t("creative.artifacts.view")}</option>
              <option value="editor">{t("creative.artifacts.edit")}</option>
            </Select>
          </Field>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-medium">{t("creative.artifacts.individual")}</summary>
          <div className="mt-3 space-y-3">
            {people.map((m) => (
              <Field key={m.id} label={m.name}>
                <Select
                  disabled={disabled}
                  value={shares[m.id] ?? ""}
                  onChange={(e) =>
                    setShares((old) => {
                      const next = { ...old };
                      if (e.target.value) next[m.id] = e.target.value as CreativeShareRole;
                      else delete next[m.id];
                      return next;
                    })
                  }
                >
                  <option value="">{t("creative.artifacts.noGrant")}</option>
                  <option value="viewer">{t("creative.artifacts.view")}</option>
                  {m.role !== "viewer" && <option value="editor">{t("creative.artifacts.edit")}</option>}
                </Select>
              </Field>
            ))}
          </div>
        </details>
        <Button variant="secondary" disabled={disabled}>
          {t("creative.artifacts.saveSharing")}
        </Button>
      </form>
    </Card>
  );
}

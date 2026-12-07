"use client";

/** The public page's text cards in the organisation profile: who the organisation is, and how to reach it. */
import { MAX_ORGANISATION_LINKS, type OrganisationProfileView } from "@academy/contracts";
import { Button, Card, Field, Input, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { Draft, SetDraft } from "./common";

/** The page's name, tagline and about text, beside the organisation's kind and its page address (neither editable). */
export function ProfileCard({ view, draft, set }: { view: OrganisationProfileView; draft: Draft; set: SetDraft }) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.organisation.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("admin.organisation.hint")}</p>
      </div>
      <Field label={t("age.kindLabel")} hint={t("age.kindHint")}>
        <Input value={t(`age.kinds.${view.kind}`)} readOnly aria-readonly data-testid="organisation-kind" />
      </Field>
      <Field label={t("admin.organisation.name")} hint={t("admin.organisation.slug", { slug: view.organisation.slug })}>
        <Input required maxLength={120} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field
        label={t("admin.organisation.tagline")}
        hint={t("admin.organisation.taglineHint", { count: 300 - draft.tagline.length })}
      >
        <Textarea rows={2} maxLength={300} value={draft.tagline} onChange={(e) => set({ tagline: e.target.value })} />
      </Field>
      <Field label={t("admin.organisation.about")} hint={t("admin.organisation.aboutHint")}>
        <Textarea rows={8} maxLength={5000} value={draft.about} onChange={(e) => set({ about: e.target.value })} />
      </Field>
    </Card>
  );
}

/** The page's contact details and its own links (up to MAX_ORGANISATION_LINKS). */
export function ContactCard({ draft, set }: { draft: Draft; set: SetDraft }) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.organisation.contact.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("admin.organisation.contact.hint")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("admin.organisation.contact.website")}>
          <Input
            type="text"
            inputMode="url"
            maxLength={500}
            placeholder="example.com"
            value={draft.website}
            onChange={(e) => set({ website: e.target.value })}
          />
        </Field>
        <Field label={t("admin.organisation.contact.email")}>
          <Input type="email" maxLength={200} value={draft.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label={t("admin.organisation.contact.phone")}>
          <Input type="tel" maxLength={40} value={draft.phone} onChange={(e) => set({ phone: e.target.value })} />
        </Field>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">{t("admin.organisation.contact.links")}</h3>
        {draft.links.map((l, i) => (
          <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
            <Input
              aria-label={t("admin.organisation.contact.linkLabel")}
              placeholder={t("admin.organisation.contact.linkLabel")}
              maxLength={40}
              className="sm:w-48"
              value={l.label}
              onChange={(e) =>
                set({ links: draft.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })
              }
            />
            <Input
              aria-label={t("admin.organisation.contact.linkUrl")}
              placeholder="https://…"
              inputMode="url"
              maxLength={500}
              value={l.url}
              onChange={(e) => set({ links: draft.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })}
            />
            <Button type="button" variant="ghost" onClick={() => set({ links: draft.links.filter((_, j) => j !== i) })}>
              {t("common.remove")}
            </Button>
          </div>
        ))}
        {draft.links.length < MAX_ORGANISATION_LINKS && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => set({ links: [...draft.links, { label: "", url: "" }] })}
          >
            {t("admin.organisation.contact.addLink")}
          </Button>
        )}
      </div>
    </Card>
  );
}

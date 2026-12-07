"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { FormDialog } from "@/components/form-dialog";
import type { HubSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";

export default function HubsPage() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [hubs, setHubs] = useState<HubSummary[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!session) return;
    api
      .hubs(session.token)
      .then((r) => setHubs(r.hubs))
      .catch((e) => setError(errorText(e)));
  }, [session, errorText]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    try {
      const { hub } = await api.createHub(session.token, { name, description });
      router.push(`/hubs/${hub.id}`);
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!session) return null;
  return (
    <div className="space-y-6">
      <section className="min-w-0 space-y-4">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{t("hubs.title")}</h1>
            <Button onClick={() => setCreating(true)}>{t("hubs.newGroup")}</Button>
          </div>
          <p className="mt-1 text-sm text-slate-500">{t("hubs.subtitle")}</p>
        </div>
        <ErrorText error={error} />
        {hubs === null ? (
          <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : hubs.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-500">{t("hubs.empty")}</p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {hubs.map((h) => (
              <Link
                key={h.id}
                href={`/hubs/${h.id}`}
                className="block min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-brand-500 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="min-w-0 font-medium break-words">{h.name}</h2>
                  {h.myRole && (
                    <span className="shrink-0">
                      <Badge>{t(`hubs.roles.${h.myRole}`)}</Badge>
                    </span>
                  )}
                </div>
                {h.description && (
                  <p className="mt-1 line-clamp-2 text-sm break-words text-slate-500">{h.description}</p>
                )}
                <p className="mt-3 text-xs text-slate-500">
                  {t("hubs.memberCount", { count: h.memberCount })} · {t("hubs.updated", { date: date(h.updatedAt) })}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
      {/* Creating happens in a window (no form beside the list). */}
      <FormDialog open={creating} onClose={() => setCreating(false)} title={t("hubs.newGroup")}>
        <ErrorText error={error} />
        <form onSubmit={create} className="space-y-3">
          <Field label={t("hubs.name")}>
            <Input
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("hubs.namePlaceholder")}
            />
          </Field>
          <Field label={t("hubs.purpose")}>
            <Textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("hubs.purposePlaceholder")}
            />
          </Field>
          <Button type="submit">{t("hubs.createGroup")}</Button>
        </form>
      </FormDialog>
    </div>
  );
}

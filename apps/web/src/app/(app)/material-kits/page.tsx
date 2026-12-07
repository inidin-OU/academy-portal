"use client";

/** The material kits page: who may see it, and the list of kits with its search, filter and editor window. */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { type Kit, type KitPlaces, type MaterialCatalog } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { type MaterialOption } from "@/components/material-picker";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { FormDialog } from "@/components/form-dialog";
import { Folds } from "@/components/fold";
import { ListToolbar, matches } from "@/components/summary-list";
import { Explain } from "@/components/steps";
import { blank, type KitEditing } from "./_kits/common";
import { KitEditor } from "./_kits/kit-editor";
import { KitFold } from "./_kits/kit-fold";

/**
 * The organisation's material kits (ADR 0086), planned under teaching (ADR 0191): a bill of
 * materials per person with optional prices, attached from here to courses and to projects of the
 * rooms I teach. Places take a version; a change makes the next one.
 */
export default function KitsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  if (!can(session.user, "teach")) return <p className="text-sm text-slate-500">{t("creative.kits.teachersOnly")}</p>;
  return <Kits token={session.token} admin={can(session.user, "manageOrg")} />;
}

function Kits({ token, admin }: { token: string; admin: boolean }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [kits, setKits] = useState<Kit[]>([]),
    [editing, setEditing] = useState<KitEditing | null>(null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [archived, setArchived] = useState(false);
  const [places, setPlaces] = useState<KitPlaces>({ courses: [], projects: [] }),
    [catalog, setCatalog] = useState<MaterialCatalog>({ freeInput: true, entries: [] });
  const [options, setOptions] = useState<MaterialOption[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all([api.kits(token).list(), api.kits(token).places(), api.materialCatalog(token).get()])
      .then(async ([r, p, c]) => {
        // While the organisation keeps no catalog of its own, the platform's standard list is offered.
        const offered: MaterialOption[] = c.entries.length
          ? c.entries
          : (await api.materialCatalog(token).standard(locale)).entries;
        if (live) {
          setKits(r.kits);
          setPlaces(p);
          setCatalog(c);
          setOptions(offered);
        }
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [token, refresh, errorText, locale]);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        setRefresh((n) => n + 1);
        setEditing(null);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  const [search, setSearch] = useState("");
  const shown = kits.filter(
    (k) => (archived || !k.archived) && matches(search, k.title, ...k.current.items.map((i) => i.name)),
  );
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.materialKits")}</h1>
        <Explain text={t("creative.kits.manageHint")} className="mt-2 max-w-3xl" />
        {admin && (
          <Link href="/admin/materials" className="mt-1 inline-block text-sm font-medium text-brand-600">
            {t("creative.catalog.manage")}
          </Link>
        )}
      </header>
      {!editing && <ErrorText error={error} />}
      <ListToolbar
        search={search}
        onSearch={setSearch}
        count={kits.filter((k) => !k.archived).length}
        shown={shown.filter((k) => !k.archived).length}
        filters={
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            {t("creative.kits.showArchived")}
          </label>
        }
        actions={<Button onClick={() => setEditing({ id: null, value: blank() })}>{t("creative.kits.new")}</Button>}
      />
      {/* A kit is put together in a large window, not on top of the list. */}
      {editing && (
        <FormDialog
          open
          onClose={() => setEditing(null)}
          size="xl"
          title={editing.id ? editing.value.title : t("creative.kits.new")}
        >
          <ErrorText error={error} />
          <KitEditor
            token={token}
            value={editing.value}
            options={options}
            only={!catalog.freeInput && catalog.entries.length > 0}
            busy={busy}
            cancel={() => setEditing(null)}
            save={(v) => run(() => (editing.id ? api.kits(token).save(editing.id, v) : api.kits(token).create(v)))}
          />
        </FormDialog>
      )}
      {!shown.length && (
        <Card>
          <p className="text-sm text-slate-500">{t("creative.kits.empty")}</p>
        </Card>
      )}
      <Folds>
        {shown.map((k) => (
          <KitFold
            key={k.id}
            k={k}
            t={t}
            locale={locale}
            places={places}
            busy={busy}
            token={token}
            reload={() => setRefresh((n) => n + 1)}
            run={run}
            edit={setEditing}
          />
        ))}
      </Folds>
    </div>
  );
}

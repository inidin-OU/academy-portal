"use client";
/**
 * The organisation's material catalog page: its entries by category, the standard list to take from, and the
 * free-input setting. The standard list and the entry row and form live in `_parts/`.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { materialCategories, type MaterialCatalog, type MaterialEntryInput } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { FormDialog } from "@/components/form-dialog";
import { Fold, Folds } from "@/components/fold";
import { ListToolbar, matches } from "@/components/summary-list";
import { TabBar, useTab } from "@/components/tabs";
import { Explain } from "@/components/steps";
import { EntryForm, EntryRow } from "./_parts/entry";
import { StandardList } from "./_parts/standard-list";

/** The page's parts (#catalog, #standard, #settings): one shown at a time. */
const PARTS = ["catalog", "standard", "settings"] as const;

/**
 * The organisation's material catalog (ADR 0194), kept by its administrators: what kits can hold,
 * the platform's standard list to take things from (ADR 0199), and whether trainers may still
 * type their own things.
 */
export default function AdminMaterialsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  if (!can(session.user, "manageOrg")) return <p className="text-sm text-slate-500">{t("admin.notForYourRoles")}</p>;
  return <Materials token={session.token} />;
}

const blank = (): MaterialEntryInput => ({
  name: "",
  unit: "",
  unitPriceCents: null,
  note: "",
  category: "other",
  link: null,
  picture: null,
});

function Materials({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const client = api.materialCatalog(token);
  const [catalog, setCatalog] = useState<MaterialCatalog | null>(null),
    [archived, setArchived] = useState(false);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<string | null>(null),
    [adding, setAdding] = useState(false);
  const [part, setPart] = useTab(PARTS);
  const [search, setSearch] = useState("");
  useEffect(() => {
    let live = true;
    void api
      .materialCatalog(token)
      .get(archived)
      .then(
        (c) => {
          if (live) setCatalog(c);
        },
        (e) => {
          if (live) setError(errorText(e));
        },
      );
    return () => {
      live = false;
    };
  }, [token, archived, refresh, errorText]);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        setRefresh((n) => n + 1);
        return true;
      } catch (e) {
        setError(errorText(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  if (!catalog) return <ErrorText error={error} />;
  const active = catalog.entries.filter((e) => !e.archived).length;
  const found = catalog.entries.filter((e) => matches(search, e.name, e.note, e.unit));
  const grouped = materialCategories
    .map((c) => [c, found.filter((e) => e.category === c)] as const)
    .filter(([, list]) => list.length);
  const editingEntry = editing ? catalog.entries.find((e) => e.id === editing) : undefined;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("nav.materialCatalog")}</h1>
        <Explain text={t("creative.catalog.hint")} className="mt-1 max-w-3xl" />
        <Link href="/material-kits" className="mt-1 inline-block text-sm font-medium text-brand-600">
          {t("creative.catalog.toKits")}
        </Link>
      </header>
      <TabBar
        tabs={PARTS.map((id) => ({ id, label: t(`creative.catalog.parts.${id}`) }))}
        value={part}
        onChange={setPart}
        label={t("nav.materialCatalog")}
      />
      {!adding && !editing && <ErrorText error={error} />}
      {part === "settings" && (
        <Card className="space-y-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={catalog.freeInput}
              disabled={busy || (catalog.freeInput && !active)}
              onChange={(e) => void run(() => client.settings(e.target.checked))}
            />
            {t("creative.catalog.freeInput")}
          </label>
          <p className="text-xs text-slate-500">{t("creative.catalog.freeInputHint")}</p>
        </Card>
      )}
      {part === "standard" && (
        <StandardList
          token={token}
          refresh={refresh}
          busy={busy}
          take={(lang, ids) => run(() => client.importDefaults({ lang, ids }))}
        />
      )}
      {part === "catalog" && (
        <section className="space-y-3">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            count={active}
            shown={found.filter((e) => !e.archived).length}
            filters={
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
                {t("creative.catalog.showArchived")}
              </label>
            }
            actions={<Button onClick={() => setAdding(true)}>{t("creative.catalog.add")}</Button>}
          />
          {!catalog.entries.length && (
            <Card>
              <p className="text-sm text-slate-500">{t("creative.catalog.empty")}</p>
            </Card>
          )}
          <Folds>
            {grouped.map(([c, list]) => (
              <Fold
                key={c}
                title={t(`creative.catalog.categories.${c}`)}
                count={list.length}
                defaultOpen={grouped.length === 1 || !!search}
              >
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {list.map((e) => (
                    <li key={e.id} className="py-2">
                      <EntryRow
                        entry={e}
                        busy={busy}
                        edit={() => setEditing(e.id)}
                        archive={() => void run(() => client.archive(e.id, !e.archived))}
                      />
                    </li>
                  ))}
                </ul>
              </Fold>
            ))}
          </Folds>
        </section>
      )}
      {/* Adding and editing in a window (no forms opening in the list). */}
      <FormDialog open={adding} onClose={() => setAdding(false)} size="lg" title={t("creative.catalog.add")}>
        <ErrorText error={error} />
        <EntryForm
          token={token}
          value={blank()}
          busy={busy}
          cancel={() => setAdding(false)}
          save={async (v) => {
            if (await run(() => client.add(v))) setAdding(false);
          }}
        />
      </FormDialog>
      {editingEntry && (
        <FormDialog open onClose={() => setEditing(null)} size="lg" title={editingEntry.name}>
          <ErrorText error={error} />
          <EntryForm
            token={token}
            value={editingEntry}
            busy={busy}
            cancel={() => setEditing(null)}
            save={async (v) => {
              if (await run(() => client.save(editingEntry.id, v))) setEditing(null);
            }}
          />
        </FormDialog>
      )}
    </div>
  );
}

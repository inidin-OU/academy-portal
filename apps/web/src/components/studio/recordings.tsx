"use client";

import { useEffect, useMemo, useState } from "react";
import type { LibraryItem } from "@academy/contracts";
import { ListToolbar, matches } from "@/components/summary-list";
import { ErrorText, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { LibraryCard, busyStatus, itemTitle } from "./library";

const KINDS = ["video", "audio"] as const;
const STATES = ["ready", "processing", "failed"] as const;
const USES = ["used", "unused"] as const;

type Kind = (typeof KINDS)[number];
type State = (typeof STATES)[number];
type Use = (typeof USES)[number];

interface Filter {
  q: string;
  kind: Kind | "";
  state: State | "";
  use: Use | "";
}

/** Uploading and waiting count as being processed: the person waits for all three the same way. */
const stateOf = (v: LibraryItem): State =>
  v.status === "ready" ? "ready" : v.status === "failed" ? "failed" : "processing";

function keep(v: LibraryItem, f: Filter) {
  if (f.kind && v.kind !== f.kind) return false;
  if (f.state && stateOf(v) !== f.state) return false;
  if (f.use === "used" && !v.usedIn) return false;
  if (f.use === "unused" && v.usedIn) return false;
  return matches(f.q, itemTitle(v), v.originalFilename, v.createdBy, v.usedIn?.courseTitle, v.usedIn?.title);
}

/** The filters above the recordings: kind, state, used in a course or not, and a search. */
function RecordingFilters({
  filter,
  onChange,
  count,
  shown,
}: {
  filter: Filter;
  onChange: (f: Filter) => void;
  count: number;
  shown: number;
}) {
  const { t } = useI18n();
  const pick = "!w-auto";
  return (
    <ListToolbar
      search={filter.q}
      onSearch={(q) => onChange({ ...filter, q })}
      searchLabel={t("studio.filters.search")}
      count={count}
      shown={shown}
      filters={
        <>
          <Select
            value={filter.kind}
            onChange={(e) => onChange({ ...filter, kind: e.target.value as Kind | "" })}
            aria-label={t("studio.filters.kind")}
            className={pick}
          >
            <option value="">{t("studio.filters.allKinds")}</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`studio.kinds.${k}`)}
              </option>
            ))}
          </Select>
          <Select
            value={filter.state}
            onChange={(e) => onChange({ ...filter, state: e.target.value as State | "" })}
            aria-label={t("studio.filters.state")}
            className={pick}
          >
            <option value="">{t("studio.filters.allStates")}</option>
            {STATES.map((s) => (
              <option key={s} value={s}>
                {t(`studio.status.${s}`)}
              </option>
            ))}
          </Select>
          <Select
            value={filter.use}
            onChange={(e) => onChange({ ...filter, use: e.target.value as Use | "" })}
            aria-label={t("studio.filters.use")}
            className={pick}
          >
            <option value="">{t("studio.filters.allUses")}</option>
            <option value="used">{t("studio.filters.used")}</option>
            <option value="unused">{t("studio.filters.unused")}</option>
          </Select>
        </>
      }
    />
  );
}

/** The organisation's recordings with filters above; reloads on its own while some are still being processed. */
export function Library({
  version,
  onNotice,
}: {
  version: number;
  onNotice: (n: { text: string; href?: string }) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState<Filter>({ q: "", kind: "", state: "", use: "" });

  useEffect(() => {
    if (!session) return;
    api.library(session.token).then(
      (r) => setItems(r.videos),
      (e) => setError(errorText(e)),
    );
  }, [session, version, tick, errorText]);

  const working = items?.some(busyStatus) ?? false;
  useEffect(() => {
    if (!working) return;
    const id = setTimeout(() => setTick((n) => n + 1), 5000);
    return () => clearTimeout(id);
  }, [working, items]);

  const shown = useMemo(() => (items ?? []).filter((v) => keep(v, filter)), [items, filter]);

  if (!items)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (items.length === 0)
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">
        {t("studio.empty")}
      </p>
    );
  return (
    <div className="space-y-4">
      <RecordingFilters filter={filter} onChange={setFilter} count={items.length} shown={shown.length} />
      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500 dark:border-slate-800">
          {t("studio.filters.noMatch")}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((item) => (
            <LibraryCard key={item.id} item={item} onChanged={() => setTick((n) => n + 1)} onNotice={onNotice} />
          ))}
        </ul>
      )}
    </div>
  );
}

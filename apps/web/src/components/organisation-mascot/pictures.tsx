"use client";

/** The mascot page's pictures part: every slot by group, with what can be done with each. */
import { useState } from "react";
import type { MascotSlotGroup, OrganisationMascotView } from "@academy/contracts";
import { MascotPreview, MascotStill } from "@/components/mascot";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { MascotAltDialog } from "@/components/organisation/mascot-alt-dialog";
import { Section } from "@/components/organisation/mascot-folder";
import { K, type PartProps } from "./common";

const GROUPS: MascotSlotGroup[] = ["emoji", "pose", "role", "portrait", "symbol"];

/** Every slot, by group: the picture its people see (the set's own or its fallback), and what can be done with it. */
export function Slots({ view, token, lang, edit, adds, rights, busy, act }: PartProps) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const has = new Set(view.live?.slots ?? []);
  // Blocked by the platform (ADR 0375): kept in the set, shown to nobody; the tile shows what its people see instead.
  const blocked = new Set(view.blocks.filter((b) => b.part === "slot").map((b) => b.key));
  const fallback = (chain: string[]) => chain.find((s) => has.has(s)) ?? t(`${K}.slots.neutral`);
  const replace = (slot: string, file: File) =>
    act(async () => {
      if (!rights) throw Object.assign(new Error(t(`${K}.rights.needed`)), { code: "mascot_rights_unconfirmed" });
      return (await api.uploadOrganisationMascotSlot(token, slot, file)) as OrganisationMascotView;
    });
  return (
    <Section title={t(`${K}.slots.title`)}>
      <p className="text-sm text-slate-500">
        {view.live
          ? t(`${K}.slots.summary`, {
              slots: view.live.slots.length,
              speech: view.live.speech.length,
              kb: Math.round(view.live.bytes / 1024),
            })
          : t(`${K}.slots.none`)}
      </p>
      <MascotPreview view={view.live?.preview ?? null}>
        {GROUPS.map((group) => (
          <Fold
            key={group}
            title={t(`${K}.slots.groups.${group}`)}
            count={view.registry.slots.filter((s) => s.group === group).length}
            lazy
          >
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
              {view.registry.slots
                .filter((s) => s.group === group)
                .map((s) => (
                  <li
                    key={s.key}
                    className="flex flex-col gap-1 rounded-lg border border-slate-200 p-2 text-center dark:border-slate-700"
                    data-slot={s.key}
                  >
                    <MascotStill slot={s.key} size={80} className="mx-auto" />
                    <code className="block truncate text-xs text-slate-500" title={s.key}>
                      {s.key}
                    </code>
                    {!has.has(s.key) && (
                      <span className="text-xs text-slate-500">
                        {t(`${K}.slots.empty`)}: {t(`${K}.slots.fallsBack`, { slot: fallback(s.fallbacks) })}
                      </span>
                    )}
                    {blocked.has(s.key) && (
                      <span
                        className="text-xs font-medium text-amber-700 dark:text-amber-300"
                        data-testid="mascot-slot-blocked"
                      >
                        {t(`${K}.slots.blocked`)}
                      </span>
                    )}
                    {edit && (
                      <span className="flex flex-wrap justify-center gap-1">
                        {adds && (
                          <label
                            className={`cursor-pointer rounded px-2 py-1 text-xs font-medium text-brand-600 hover:bg-slate-50 dark:hover:bg-slate-800 ${busy || !rights ? "pointer-events-none opacity-50" : ""}`}
                          >
                            {t(`${K}.slots.replace`)}
                            <input
                              type="file"
                              className="sr-only"
                              accept="image/png,image/webp,image/jpeg"
                              disabled={busy || !rights}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void replace(s.key, f);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                        {has.has(s.key) && (
                          <>
                            {adds && (
                              <button
                                type="button"
                                className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
                                disabled={busy}
                                onClick={() => setEditing(s.key)}
                              >
                                {t(`${K}.slots.editAlt`)}
                              </button>
                            )}
                            <button
                              type="button"
                              className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
                              disabled={busy}
                              onClick={async () => {
                                if (
                                  await askConfirm(
                                    t(`${K}.slots.confirmRemove`, { slot: s.key, fallback: fallback(s.fallbacks) }),
                                  )
                                )
                                  void act(() => api.removeOrganisationMascotSlot(token, s.key, lang));
                              }}
                            >
                              {t(`${K}.slots.remove`)}
                            </button>
                          </>
                        )}
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          </Fold>
        ))}
      </MascotPreview>
      {editing && view.live?.alt[editing] && (
        <MascotAltDialog
          view={view}
          token={token}
          slot={editing}
          alt={view.live.alt[editing]!}
          busy={busy}
          save={(alt) =>
            void act(async () => {
              const v = await api.saveOrganisationMascotAlt(token, editing, alt, lang);
              setEditing(null);
              return v;
            })
          }
          close={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

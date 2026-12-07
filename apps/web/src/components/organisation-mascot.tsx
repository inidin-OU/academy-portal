"use client";

/** Manage → Organisation → Mascot: the page with its parts, the choice of figure and the names and text. */
import { useEffect, useState, type FormEvent } from "react";
import {
  organisationMascots,
  type MascotTextOrigin,
  type OrganisationMascot,
  type OrganisationMascotView,
} from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { Notice } from "@/components/auth-card";
import { OrganisationMascotBlocks } from "@/components/organisation-mascot-blocks";
import { MascotTexts } from "@/components/mascot-texts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { PillTabs, useSubTab } from "@/components/tabs";
import { Folder, Section } from "@/components/organisation/mascot-folder";
import { K } from "./organisation-mascot/common";
import { Slots } from "./organisation-mascot/pictures";
import { Speech } from "./organisation-mascot/speech";

/** The mascot page's parts (#mascot/pictures …). */
const MASCOT_PARTS = ["choice", "names", "pictures", "speech", "remove"] as const;
type MascotPart = (typeof MASCOT_PARTS)[number];

/** The part asked for when it is shown, else the choice. */
const currentOf = (parts: MascotPart[], part: MascotPart) => (parts.includes(part) ? part : "choice");

/** The parts shown: all with a set (removing it only for editors), else the choice and names, else the choice. */
const partsOf = (view: OrganisationMascotView, edit: boolean): MascotPart[] =>
  view.set
    ? ["choice", "names", "pictures", "speech", ...(edit ? (["remove"] as const) : [])]
    : view.feature
      ? ["choice", "names"]
      : ["choice"];

/**
 * Manage → Organisation → Mascot (ADR 0370): how the learning companion looks to the organisation's
 * people, and its own mascot: names, the text about the figure, a folder by slot names, single slots
 * and speech loops, with the same preview its people get. Hidden in a single instance.
 */
export function OrganisationMascotPanel({ token }: { token: string }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<OrganisationMascotView | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rights, setRights] = useState(false);
  const [part, setPart] = useSubTab<MascotPart>(MASCOT_PARTS);
  const lang = locale.slice(0, 2);

  useEffect(() => {
    api.organisationMascot(token, lang).then(setView, (e) => setError(errorText(e)));
  }, [token, lang, errorText]);

  const reload = async () => setView(await api.organisationMascot(token, lang));
  const act = async (run: () => Promise<OrganisationMascotView | void>, done?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const v = await run();
      if (v) setView(v);
      if (done) setNotice(done);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!view)
    return (
      <Card>
        <ErrorText error={error} />
      </Card>
    );
  const edit = view.canEdit;
  const adds = edit && view.feature;

  // One part at a time (#mascot/pictures …); with no set yet only the choice and the names.
  const parts = partsOf(view, edit);
  const current = currentOf(parts, part);

  return (
    <div className="max-w-4xl space-y-6" data-testid="organisation-mascot-panel">
      {parts.length > 1 && (
        <PillTabs
          tabs={parts.map((id) => ({ id, label: t(`${K}.parts.${id}`) }))}
          value={current}
          onChange={setPart}
          label={t(`${K}.title`)}
        />
      )}
      {notice && <Notice>{notice}</Notice>}
      <ErrorText error={error} />
      {current === "choice" && (
        <>
          <Choice
            view={view}
            busy={busy}
            choose={(m) => void act(() => api.chooseOrganisationMascot(token, m, lang), t(`${K}.saved`))}
          />
          <OrganisationMascotBlocks view={view} />
        </>
      )}
      {current === "names" && (
        <>
          <Names
            view={view}
            edit={adds}
            busy={busy}
            save={(body) => void act(() => api.saveOrganisationMascotNames(token, body, lang), t(`${K}.set.saved`))}
          />
          {view.set && (
            <About
              view={view}
              token={token}
              edit={adds}
              busy={busy}
              save={(about) => void act(() => api.saveOrganisationMascotAbout(token, about, lang), t(`${K}.set.saved`))}
            />
          )}
        </>
      )}
      {current === "pictures" && view.set && (
        <>
          {adds && (
            <Card className="space-y-2">
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-brand-600"
                  checked={rights}
                  onChange={(e) => setRights(e.target.checked)}
                  data-testid="mascot-rights"
                />
                <span>
                  <span className="font-medium">{t(`${K}.rights.label`)}</span>
                  <span className="block text-xs text-slate-500">{t(`${K}.rights.hint`)}</span>
                </span>
              </label>
            </Card>
          )}
          {view.pending && edit && (
            <p className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t(`${K}.folder.draftOpen`)}
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await api.dropOrganisationMascotDraft(token);
                    return api.organisationMascot(token, lang);
                  })
                }
              >
                {t(`${K}.folder.dropDraft`)}
              </Button>
            </p>
          )}
          {adds && (
            <Folder view={view} token={token} lang={lang} rights={rights} onDone={(v) => setView(v)} reload={reload} />
          )}
          <Slots
            view={view}
            token={token}
            lang={lang}
            edit={edit}
            adds={adds}
            rights={rights}
            busy={busy}
            act={act}
            reload={reload}
          />
        </>
      )}
      {current === "speech" && view.set && (
        <>
          {adds && !rights && <p className="text-sm text-slate-500">{t(`${K}.parts.rightsFirst`)}</p>}
          <Speech
            view={view}
            token={token}
            lang={lang}
            edit={edit}
            adds={adds}
            rights={rights}
            busy={busy}
            act={act}
            reload={reload}
          />
        </>
      )}
      {current === "remove" && edit && (
        <Card className="space-y-3 border-red-200 dark:border-red-900/60">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${K}.parts.removeHint`)}</p>
          <Button
            variant="ghost"
            className="text-red-700! dark:text-red-400!"
            disabled={busy}
            onClick={async () => {
              if (await askConfirm(t(`${K}.remove.confirm`))) void act(() => api.removeOrganisationMascot(token, lang));
            }}
          >
            {t(`${K}.remove.button`)}
          </Button>
        </Card>
      )}
    </div>
  );
}

function Choice({
  view,
  busy,
  choose,
}: {
  view: OrganisationMascotView;
  busy: boolean;
  choose: (m: OrganisationMascot) => void;
}) {
  const { t } = useI18n();
  // "Own" is for global administrators, and only with the plan's feature.
  const closed = (c: OrganisationMascot) => c === "own" && (!view.feature || !view.canEdit);
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t(`${K}.title`)}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t(`${K}.hint`)}</p>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-3" disabled={busy} data-testid="organisation-mascot">
        <legend className="sr-only">{t(`${K}.title`)}</legend>
        {organisationMascots.map((choice) => (
          <label
            key={choice}
            className={`flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm has-[:checked]:border-brand-600 dark:border-slate-700 ${closed(choice) && view.choice !== choice ? "opacity-60" : ""}`}
          >
            <input
              type="radio"
              name="organisation-mascot"
              className="mt-0.5 size-4 shrink-0 accent-brand-600"
              checked={view.choice === choice}
              disabled={closed(choice) && view.choice !== choice}
              onChange={() => choose(choice)}
            />
            <span>
              <span className="font-medium">{t(`${K}.${choice}`)}</span>
              <span className="block text-xs text-slate-500">{t(`${K}.${choice}Hint`)}</span>
              {choice === "own" && !view.feature && (
                <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">{t(`${K}.ownNoFeature`)}</span>
              )}
              {choice === "own" && view.feature && !view.canEdit && (
                <span className="mt-1 block text-xs text-slate-500">{t(`${K}.ownGlobalOnly`)}</span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      {view.fallback && (
        <p
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
          data-testid="mascot-fallback"
        >
          {t(
            `${K}.${view.fallback === "plan" ? "fallbackPlan" : view.fallback === "blocked" ? "fallbackBlocked" : "fallbackNoSet"}`,
          )}
        </p>
      )}
    </Card>
  );
}

function Names({
  view,
  edit,
  busy,
  save,
}: {
  view: OrganisationMascotView;
  edit: boolean;
  busy: boolean;
  save: (b: { name: string; spokenName: string }) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(view.set?.name ?? "");
  const [spokenName, setSpokenName] = useState(view.set?.spokenName ?? "");
  useEffect(() => {
    setName(view.set?.name ?? "");
    setSpokenName(view.set?.spokenName ?? "");
  }, [view.set?.name, view.set?.spokenName]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save({ name: name.trim(), spokenName: spokenName.trim() });
  };
  return (
    <Section title={t(`${K}.set.title`)} intro={t(`${K}.set.intro`)}>
      {!view.set && <p className="text-sm text-slate-500">{t(`${K}.set.none`)}</p>}
      {!view.canEdit && <p className="text-sm text-slate-500">{t(`${K}.set.readOnly`)}</p>}
      {view.canEdit && !view.feature && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t(`${K}.set.noFeature`)}</p>
      )}
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={t(`${K}.set.name`)} hint={t(`${K}.set.nameHint`)}>
          <Input required maxLength={60} value={name} disabled={!edit} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t(`${K}.set.spokenName`)} hint={t(`${K}.set.spokenNameHint`)}>
          <Input
            required
            maxLength={60}
            value={spokenName}
            disabled={!edit}
            onChange={(e) => setSpokenName(e.target.value)}
          />
        </Field>
        {edit && (
          <div>
            <Button type="submit" disabled={busy}>
              {t(`${K}.set.save`)}
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

/** The text about the figure, per language (ADR 0376): the editor is components/mascot-texts.tsx. */
function About({
  view,
  token,
  edit,
  busy,
  save,
}: {
  view: OrganisationMascotView;
  token: string;
  edit: boolean;
  busy: boolean;
  save: (body: { about: Record<string, string>; origin?: MascotTextOrigin }) => void;
}) {
  const { t } = useI18n();
  return (
    <Section title={t(`${K}.about.title`)} intro={t(`${K}.about.hint`)}>
      <MascotTexts
        key={view.live?.version ?? "none"}
        view={view}
        token={token}
        kind="about"
        texts={view.live?.about ?? {}}
        origin={view.live?.aboutOrigin}
        readOnly={!edit}
        busy={busy}
        hint={t(`${K}.about.rules`, { max: view.limits.about })}
        saveLabel={t(`${K}.about.save`)}
        save={(about, origin) => save({ about, origin })}
      />
    </Section>
  );
}

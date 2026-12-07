"use client";

/** What the language trainer shows: a session, a placement, "learned today", and my languages. */

import {
  cefrLevels,
  correctionTimings,
  languageSkills,
  type CorrectionTiming,
  type MyLanguagesView,
  type SkillLevel,
} from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { LanguageFlag, languageSplash } from "../language-flag";
import { MentorPanel } from "../mentor-panel";
import { MascotStill } from "../mascot";
import { SITUATIONS, LANGUAGES, LanguagePicker, Session, EvidenceSwitch } from "./common";
import type { Ready, Trainer } from "./use-trainer";

/** A practice session: pause, correction, finish, and the partner. */
export function practiceView(c: Ready, active: Extract<Session, { kind: "practice" }>) {
  const { busy, pending, error, t, name, dots, finish, change } = c;
  const s = active.session;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="trainer-session">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 text-sm dark:border-slate-800">
        <Button
          type="button"
          variant="ghost"
          disabled={pending === "pause"}
          aria-busy={pending === "pause"}
          onClick={() => void change({ status: "paused" })}
        >
          ← {t("trainer.pause")}
          {dots("pause")}
        </Button>
        <span className="flex items-center gap-1.5 font-medium">
          <MascotStill slot="role.languages.portrait" size={24} className="rounded-full" />
          <LanguageFlag code={s.language} />
          {name(s.language)}
        </span>
        <span className="text-slate-500">{t(`trainer.modes.${s.mode}`)}</span>
        <span className="flex-1" />
        <label className="flex items-center gap-1 text-xs text-slate-500">
          {t("trainer.correction")}
          <Select
            className="py-0.5 text-xs"
            value={s.correction}
            onChange={(e) => void change({ correction: e.target.value as CorrectionTiming })}
          >
            {correctionTimings.map((c) => (
              <option key={c} value={c}>
                {t(`trainer.corrections.${c}`)}
              </option>
            ))}
          </Select>
        </label>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          aria-busy={pending === "finish"}
          onClick={() => void finish()}
          data-testid="trainer-finish"
        >
          {t("trainer.finish")}
          {dots("finish")}
        </Button>
      </div>
      {s.situation && (
        <p className="px-4 pt-2 text-xs text-slate-500" data-testid="trainer-situation-shown">
          {t("trainer.situationShown", {
            scenario: s.situation.scenario,
            aiRole: s.situation.aiRole,
            goal: s.situation.goal,
          })}
        </p>
      )}
      {s.goal && <p className="px-4 pt-2 text-xs text-slate-500">{t("trainer.goal", { goal: s.goal })}</p>}
      <ErrorText error={error} />
      <MentorPanel
        key={s.id}
        practice={{ sessionId: s.id, conversationId: s.conversationId, language: s.language }}
        className="min-h-0 flex-1 rounded-none border-0"
      />
    </div>
  );
}

/** A placement's start screen (ADR 0301). */
export function placementStartView(c: Ready, active: Extract<Session, { kind: "placement" }>) {
  const { setActive, t, name } = c;
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm" data-testid="trainer-placement-start">
      <h3 className="flex items-center gap-2 font-semibold">
        <LanguageFlag code={active.language} className="h-4 w-6" />
        {t("trainer.placementStart.title", { language: name(active.language) })}
      </h3>
      <p>{t("trainer.placementStart.what")}</p>
      <p className="text-slate-600 dark:text-slate-300">{t("trainer.placementStart.use")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => setActive({ ...active, started: true })}
          data-testid="trainer-start-placement"
        >
          {t("trainer.placementStart.start")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setActive(null)}>
          {t("trainer.back")}
        </Button>
      </div>
    </div>
  );
}

/** A placement conversation, and finishing it. */
export function placementView(c: Ready, active: Extract<Session, { kind: "placement" }>) {
  const { setActive, busy, error, t, name, finishPlacement } = c;
  const partner = { language: active.language, placement: true, strictness: "gentle" as const };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="trainer-session">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 text-sm dark:border-slate-800">
        <Button type="button" variant="ghost" onClick={() => setActive(null)}>
          ← {t("trainer.back")}
        </Button>
        <span className="flex items-center gap-1.5 font-medium">
          <LanguageFlag code={active.language} />
          {name(active.language)}
        </span>
        <span className="text-slate-500">{t("trainer.placement")}</span>
        <span className="flex-1" />
        <Button
          type="button"
          disabled={busy || !active.conversationId}
          onClick={() => void finishPlacement()}
          data-testid="trainer-finish-placement"
        >
          {t("trainer.finishPlacement")}
        </Button>
      </div>
      <p className="px-4 pt-3 text-xs text-slate-500">{t("trainer.placementIntro")}</p>
      <ErrorText error={error} />
      <MentorPanel
        key={`${active.kind}-${active.language}`}
        partner={partner}
        onConversation={(id) => setActive((a) => (a ? { ...a, conversationId: id } : a))}
        className="min-h-0 flex-1 rounded-none border-0"
      />
    </div>
  );
}

/** "Learned today" after finishing a session (ADR 0220). */
export function learnedView(c: Ready, learned: NonNullable<Trainer["learned"]>) {
  const { setLearned, t, name, saveWords } = c;
  const v = learned.view;
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm" data-testid="trainer-learned">
      <h3 className="flex items-center gap-2 font-semibold">
        <LanguageFlag code={learned.language} className="h-4 w-6" />
        {t("trainer.learned.title", { language: name(learned.language) })}
      </h3>
      <p>{v.summary}</p>
      {v.words.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium">{t("trainer.learned.words")}</h4>
          <ul className="space-y-1">
            {v.words.map((w) => (
              <li key={w.word}>
                <span className="font-medium">{w.word}</span> – {w.meaning}
              </li>
            ))}
          </ul>
          {learned.saved === "yes" ? (
            <p className="text-emerald-700 dark:text-emerald-400">{t("trainer.learned.saved")}</p>
          ) : learned.saved === "pro" ? (
            <div className="space-y-1">
              <Button type="button" variant="secondary" disabled data-testid="trainer-save-words">
                {t("trainer.learned.save")}
              </Button>
              <p className="text-xs text-slate-500">{t("trainer.learned.proOnly")}</p>
            </div>
          ) : (
            <Button type="button" variant="secondary" onClick={() => void saveWords()}>
              {t("trainer.learned.save")}
            </Button>
          )}
        </div>
      )}
      {v.evidence && v.evidence.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium">{t("trainer.learned.shown")}</h4>
          <ul className="space-y-1">
            {v.evidence.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2">
                <Badge tone={e.stage === "alone" || e.stage === "again" ? "green" : "slate"}>
                  {t(`trainer.stages.${e.stage}`)}
                </Badge>
                <span>{e.canDo}</span>
                <span className="text-slate-500">({t(`trainer.skills.${e.skill}`)})</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">{t("trainer.learned.forYou")}</p>
        </div>
      )}
      <Button type="button" onClick={() => setLearned(null)}>
        {t("trainer.back")}
      </Button>
    </div>
  );
}

/** One of my languages: my skills, what is due, open sessions, a situation, and practising. */
export function languageCard(c: Ready, view: MyLanguagesView, p: MyLanguagesView["languages"][number]) {
  const {
    setActive,
    open,
    situation,
    setSituation,
    progress,
    busy,
    pending,
    setError,
    t,
    errorText,
    name,
    levelName,
    dots,
    token,
    load,
    practise,
  } = c;
  return (
    <section
      key={p.language}
      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
      style={languageSplash(p.language)}
      data-testid={`trainer-${p.language}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <LanguageFlag code={p.language} className="h-4 w-6" />
          {name(p.language)}
        </h3>
        <Badge tone={p.source === "placement" ? "brand" : "slate"}>{t(`trainer.source.${p.source}`)}</Badge>
      </div>
      {p.goals.length > 0 && <p className="text-slate-600 dark:text-slate-300">{p.goals.join(" · ")}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {languageSkills.map((s) => (
          <div key={s} className="flex justify-between gap-2">
            <dt className="text-slate-500">{t(`trainer.skills.${s}`)}</dt>
            <dd className="font-medium">{levelName(p.skills[s])}</dd>
          </div>
        ))}
      </dl>
      {p.source === "placement" && <p className="text-xs text-slate-500">{t("trainer.estimate")}</p>}
      {(progress[p.language]?.due ?? []).length > 0 && (
        <div className="space-y-1" data-testid={`trainer-due-${p.language}`}>
          <h4 className="font-medium">{t("trainer.due")}</h4>
          <ul className="space-y-1">
            {progress[p.language]!.due.map((d) => (
              <li key={d.canDo} className="flex flex-wrap items-center gap-2">
                <span>{d.canDo}</span>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  aria-busy={pending === `${p.language}:guided:${d.canDo}`}
                  onClick={() => void practise(p.language, "guided", { goal: d.canDo })}
                >
                  {t("trainer.review")}
                  {dots(`${p.language}:guided:${d.canDo}`)}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(open[p.language] ?? []).length > 0 && (
        <ul className="space-y-1">
          {(open[p.language] ?? []).map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600 dark:text-slate-300">
                {t(`trainer.modes.${x.mode}`)}
                {x.goal ? `: ${x.goal}` : ""}
              </span>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setActive({ language: p.language, kind: "practice", session: x })}
              >
                {t("trainer.resume")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {situation?.language === p.language && situationForm(c, p, situation)}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy}
          aria-busy={pending === `${p.language}:guided:`}
          onClick={() => void practise(p.language, "guided")}
          data-testid="trainer-practise"
        >
          {t("trainer.practise")}
          {dots(`${p.language}:guided:`)}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => setSituation({ language: p.language, scenario: "", aiRole: "", goal: "" })}
          data-testid="trainer-situation"
        >
          {t("trainer.situationButton")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          aria-busy={pending === `${p.language}:free:`}
          onClick={() => void practise(p.language, "free")}
        >
          {t("trainer.talk")}
          {dots(`${p.language}:free:`)}
        </Button>
        {view.placement && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setActive({ language: p.language, kind: "placement", started: false, conversationId: null })}
          >
            {t("trainer.placement")}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={() => void api.removeLanguage(token, p.language).then(load, (e) => setError(errorText(e)))}
        >
          {t("trainer.remove")}
        </Button>
      </div>
    </section>
  );
}

/** A situation to play: ideas, the scenario, the partner's role and my goal. */
export function situationForm(
  c: Ready,
  p: MyLanguagesView["languages"][number],
  situation: NonNullable<Trainer["situation"]>,
) {
  const { setSituation, busy, pending, t, dots, practise } = c;
  return (
    <form
      className="grid gap-2 rounded-md bg-slate-50 p-2 dark:bg-slate-800/50"
      onSubmit={(e) => {
        e.preventDefault();
        void practise(p.language, "situation", {
          situation: { scenario: situation.scenario, aiRole: situation.aiRole, goal: situation.goal },
        });
      }}
    >
      <div className="flex flex-wrap gap-1.5" data-testid="trainer-situation-ideas">
        {SITUATIONS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() =>
              setSituation({
                ...situation,
                scenario: t(`trainer.situation.ideas.${k}.scenario`),
                aiRole: t(`trainer.situation.ideas.${k}.aiRole`),
                goal: t(`trainer.situation.ideas.${k}.goal`),
              })
            }
            className="rounded-full border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:border-brand-500 hover:text-brand-700 dark:border-slate-700 dark:text-slate-300"
          >
            {t(`trainer.situation.ideas.${k}.label`)}
          </button>
        ))}
      </div>
      <Input
        required
        placeholder={t("trainer.situation.scenario")}
        value={situation.scenario}
        onChange={(e) => setSituation({ ...situation, scenario: e.target.value })}
      />
      <Input
        required
        placeholder={t("trainer.situation.aiRole")}
        value={situation.aiRole}
        onChange={(e) => setSituation({ ...situation, aiRole: e.target.value })}
      />
      <Input
        required
        placeholder={t("trainer.situation.goal")}
        value={situation.goal}
        onChange={(e) => setSituation({ ...situation, goal: e.target.value })}
      />
      <Button type="submit" disabled={busy} aria-busy={pending === `${p.language}:situation:`}>
        {t("trainer.situation.start")}
        {dots(`${p.language}:situation:`)}
      </Button>
    </form>
  );
}

/** My languages, the evidence switch and adding a language. */
export function homeView(c: Ready) {
  const { view, setView, adding, setAdding, busy, error, t, name, levelName, token, add } = c;
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm" data-testid="trainer">
      <div className="flex items-center gap-3">
        {/* The figure with its headset (ADR 0368, plan 7.1). */}
        <MascotStill slot="role.languages.pose" size={56} />
        <p className="text-slate-600 dark:text-slate-300">{t("trainer.intro")}</p>
      </div>
      {view?.languages.map((p) => languageCard(c, view, p))}
      {view && (
        <EvidenceSwitch
          token={token}
          evidence={view.evidence}
          onChange={(evidence) => setView({ ...view, evidence })}
        />
      )}
      <form onSubmit={add} className="space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
        <h3 className="font-semibold">{t("trainer.add")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              {t("trainer.language")}
            </span>
            <LanguagePicker
              value={adding.language}
              options={LANGUAGES.filter((l) => !view?.languages.some((p) => p.language === l))}
              onChange={(language) => setAdding({ ...adding, language })}
              name={name}
              placeholder={t("age.fields.choose")}
            />
          </div>
          <Field label={t("trainer.myLevel")} hint={t("trainer.myLevelHint")}>
            <Select
              value={adding.level}
              onChange={(e) => setAdding({ ...adding, level: e.target.value as SkillLevel })}
            >
              {(["unknown", ...cefrLevels] as SkillLevel[]).map((l) => (
                <option key={l} value={l}>
                  {levelName(l)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button type="submit" disabled={busy || !adding.language}>
          {t("trainer.addButton")}
        </Button>
      </form>
      <ErrorText error={error} />
    </div>
  );
}

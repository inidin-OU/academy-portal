"use client";
// The lesson form's fields by the item's kind: lab exercises, quizzes, live sessions and the others (ADR 0050, 0594).

import { IoTestsEditor } from "@/components/lab-io-tests";
import { NewCourseDeck } from "./new-course-deck";
import { MarkdownEditor } from "@/components/markdown-editor";
import Link from "next/link";
import { labLanguageNames, labLanguages, type LabLanguage } from "@academy/contracts";
import { QuizBuilder, QuizRulesEditor } from "@/components/authoring";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { View } from "./use-view";

/** A lab item: language, instructions, starter code, unit and input/output tests, time limit. */
export function LabFields({ v }: { v: View }) {
  const {
    type,
    body,
    setBody,
    labLanguage,
    setLabLanguage,
    starter,
    setStarter,
    tests,
    setTests,
    ioTests,
    setIoTests,
    labSeconds,
    setLabSeconds,
    labRuntime,
    unitTests,
    t,
  } = v;
  return (
    <>
      {type === "lab" && (
        <>
          <Field
            label={t("author.item.language")}
            hint={
              labRuntime && !labRuntime.languages.includes(labLanguage)
                ? t("author.item.languageUnavailable")
                : undefined
            }
          >
            <Select
              value={labLanguage}
              onChange={(e) => setLabLanguage(e.target.value as LabLanguage)}
              className="sm:max-w-56"
            >
              {labLanguages.map((l) => (
                <option key={l} value={l}>
                  {labRuntime && !labRuntime.languages.includes(l)
                    ? t("author.item.languageNotYet", { language: labLanguageNames[l] })
                    : labLanguageNames[l]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("author.item.instructions")} hint={t("author.format.hint")}>
            <MarkdownEditor value={body} onChange={setBody} placeholder={t("author.item.instructionsPlaceholder")} />
          </Field>
          <Field label={t("author.item.starterCode")}>
            <Textarea
              rows={4}
              value={starter}
              onChange={(e) => setStarter(e.target.value)}
              className="font-mono"
              spellCheck={false}
            />
          </Field>
          {unitTests && (
            <Field
              label={t("author.item.tests")}
              hint={labLanguage === "python" ? t("author.item.testsHintPython") : t("author.item.testsHintJavascript")}
            >
              <Textarea
                rows={5}
                value={tests}
                onChange={(e) => setTests(e.target.value)}
                className="font-mono"
                spellCheck={false}
              />
            </Field>
          )}
          <IoTestsEditor value={ioTests} onChange={setIoTests} />
          <Field label={t("author.item.labSeconds")} hint={t("author.item.labSecondsHint")}>
            <Input
              type="number"
              min={0.5}
              max={30}
              step={0.5}
              value={labSeconds}
              onChange={(e) => setLabSeconds(e.target.value)}
              className="max-w-28"
            />
          </Field>
        </>
      )}
    </>
  );
}

/** A quiz item: its rules, pass mark and questions. */
export function QuizFields({ v }: { v: View }) {
  const { module, type, questions, setQuestions, passPct, setPassPct, rules, setRules, session, t } = v;
  return (
    <>
      {type === "quiz" && (
        <>
          <QuizBuilder questions={questions} onChange={setQuestions} courseId={module.courseId} />
          {session && <QuizRulesEditor token={session.token} value={rules} onChange={setRules} />}
          <Field label={t("author.item.passMark")}>
            <Input
              type="number"
              min={0}
              max={100}
              value={passPct}
              onChange={(e) => setPassPct(e.target.value)}
              className="max-w-28"
            />
          </Field>
        </>
      )}
    </>
  );
}

/** A presentation, whiteboard or diagram to show, picked from one's own. */
export function ContentPickers({ v }: { v: View }) {
  const {
    module,
    title,
    type,
    presentations,
    setPresentations,
    presentationId,
    setPresentationId,
    whiteboards,
    whiteboardId,
    setWhiteboardId,
    diagrams,
    diagramId,
    setDiagramId,
    t,
  } = v;
  return (
    <>
      {type === "presentation" && presentations && (
        <div className="space-y-1">
          {presentations.length === 0 ? (
            <p className="text-sm text-slate-500">{t("studio.presentations.picker.none")}</p>
          ) : (
            <Field label={t("studio.presentations.picker.label")}>
              <Select
                required
                value={presentationId}
                onChange={(e) => setPresentationId(e.target.value)}
                className="sm:max-w-md"
              >
                <option value="" disabled>
                  {t("studio.presentations.picker.choose")}
                </option>
                {presentations.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({t(`studio.presentations.kinds.${p.kind}`)})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <NewCourseDeck
            courseId={module.courseId}
            title={title}
            chosenId={presentationId}
            onMade={(id) => {
              setPresentations(null);
              setPresentationId(id);
            }}
          />
          <Link href="/presentations" className="text-xs text-teal-700 underline dark:text-teal-300">
            {t("studio.presentations.picker.openStudio")}
          </Link>
        </div>
      )}
      {type === "whiteboard" && whiteboards && (
        <div className="space-y-1">
          {whiteboards.length === 0 ? (
            <p className="text-sm text-slate-500">{t("whiteboard.picker.none")}</p>
          ) : (
            <Field label={t("whiteboard.picker.label")}>
              <Select
                required
                value={whiteboardId}
                onChange={(e) => setWhiteboardId(e.target.value)}
                className="sm:max-w-md"
              >
                <option value="" disabled>
                  {t("whiteboard.picker.choose")}
                </option>
                {whiteboards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Link href="/whiteboard" className="text-xs text-teal-700 underline dark:text-teal-300">
            {t("whiteboard.picker.open")}
          </Link>
        </div>
      )}
      {type === "diagram" && diagrams && (
        <div className="space-y-1">
          {diagrams.length === 0 ? (
            <p className="text-sm text-slate-500">{t("diagrams.picker.none")}</p>
          ) : (
            <Field label={t("diagrams.picker.label")}>
              <Select required value={diagramId} onChange={(e) => setDiagramId(e.target.value)} className="sm:max-w-md">
                <option value="" disabled>
                  {t("diagrams.picker.choose")}
                </option>
                {diagrams.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Link href="/diagrams" className="text-xs text-teal-700 underline dark:text-teal-300">
            {t("diagrams.picker.open")}
          </Link>
        </div>
      )}
    </>
  );
}

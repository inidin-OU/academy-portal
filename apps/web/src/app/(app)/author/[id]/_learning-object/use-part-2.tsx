"use client";

import { type FormEvent } from "react";
import { api } from "@/lib/api";
import { validOf, type AuthorableType } from "./common";
import type { Part1 } from "./use-part-1";

/** LearningObjectForm's hooks and actions, part 2 of 2, in their original order. */
export function useLearningObjectFormPart2(c: Part1) {
  const {
    module,
    item,
    onDone,
    sessionContent,
    type,
    title,
    minutes,
    tags,
    body,
    questions,
    passPct,
    assignment,
    policy,
    rules,
    labLanguage,
    starter,
    tests,
    ioTests,
    labSeconds,
    setError,
    setBusy,
    fromStudio,
    presentationId,
    whiteboardId,
    diagramId,
    errorText,
    unitTests,
    content,
    session,
  } = c;
  const valid = validOf({
    type,
    item,
    sessionContent,
    body,
    questions,
    passPct,
    rules,
    labLanguage,
    starter,
    tests,
    unitTests,
    ioTests,
    labSeconds,
    presentationId,
    whiteboardId,
    diagramId,
    assignment,
    policy,
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session || !valid) return;
    setError(null);
    setBusy(true);
    // Video durations come from processing.
    const durationSeconds = type === "video" ? undefined : Math.round(Number(minutes || 0) * 60);
    try {
      if (item) {
        await api.updateLearningObject(session.token, item.id, { title, durationSeconds, skillTags: tags, content });
      } else if (type === "video" && fromStudio) {
        const { learningObject } = await api.insertVideo(session.token, fromStudio, { moduleId: module.id, title });
        if (tags.length) await api.updateLearningObject(session.token, learningObject.id, { skillTags: tags });
      } else {
        await api.addLearningObject(session.token, module.id, {
          type: type as AuthorableType,
          title,
          durationSeconds: durationSeconds ?? 0,
          skillTags: tags,
          content: content ?? {},
        });
      }
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return { valid, submit };
}

export type Part2 = ReturnType<typeof useLearningObjectFormPart2>;

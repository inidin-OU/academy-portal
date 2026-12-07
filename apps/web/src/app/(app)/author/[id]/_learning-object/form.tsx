"use client";

/** The form that adds an item to a module or edits one. */

import { TopicInput } from "@/components/authoring";
import { useView } from "./use-view";
import type { Props } from "./props";
import { SessionPicker, TypeTitleFields, TypeEditors, VideoFields, FormActions } from "./parts";
import { LabFields, QuizFields, ContentPickers } from "./fields";

/** Adds an item to `module`, or edits `item` (whose type then stays fixed). */
export function LearningObjectForm(props: Props) {
  const v = useView(props);
  const { skills, tags, setTags, submit } = v;
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
      <SessionPicker v={v} />
      <TypeTitleFields v={v} />
      <TopicInput value={tags} onChange={setTags} skills={skills} />
      <TypeEditors v={v} />
      <LabFields v={v} />
      <QuizFields v={v} />
      <ContentPickers v={v} />
      <VideoFields v={v} />
      <FormActions v={v} />
    </form>
  );
}

/**
 * The topic kits' store (ADR 0179): topics with their competency graph, blocks with versions and
 * variants, module templates, project templates and pinned compositions. The platform area reads
 * and changes it; a person's own projects are never listed here.
 */
import type { Sql } from "../db/client.js";
import { type CourseToCompose, composeCourseWith } from "./store/compositions.js";

export {
  topicSummaries,
  deleteTopic,
  createTopic,
  updateTopic,
  environmentFromDesign,
  saveCompetencies,
} from "./store/topics.js";
export {
  versionView,
  blockView,
  saveBlock,
  createVersion,
  updateVersion,
  deleteVersion,
  recordKitCheck,
  approveVersion,
  blockVersion,
} from "./store/blocks.js";
export { saveModule, projectView, saveProject } from "./store/templates.js";
export {
  type TopicText,
  textHash,
  textKey,
  moduleTexts,
  projectTexts,
  milestoneTexts,
  withTexts,
} from "./store/texts.js";
export { compositionView, type CourseToCompose } from "./store/compositions.js";
export { topicView, applyPlan } from "./store/topic-view.js";

/**
 * Pins a course's composition for a project: each block (or each block of a module) as its newest
 * approved version in the asked variant and language, and the milestones as they are now. Refused
 * when a block has no such version. The new composition becomes the current one; the earlier stays.
 * In a `language` other than the topic's, blocks default to their translations and the milestones'
 * texts are pinned translated; refused while a text the learner reads isn't translated from its
 * original as it is now (ADR 0248).
 */
export async function composeCourse(sql: Sql, topicId: string, course: CourseToCompose): Promise<string> {
  return composeCourseWith(sql, topicId, course);
}

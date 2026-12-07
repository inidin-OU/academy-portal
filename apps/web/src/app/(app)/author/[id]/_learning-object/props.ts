import { type CourseModule, type LearningObject, type Skill } from "@academy/contracts";

/** What LearningObjectForm is given. */
export interface Props {
  module: CourseModule;
  item?: LearningObject;
  skills: Skill[];
  onDone: () => void;
}

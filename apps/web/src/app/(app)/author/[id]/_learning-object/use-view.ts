/** LearningObjectForm's hooks, composed in their original order. */
import type { Props } from "./props";
import { useLearningObjectFormPart1 } from "./use-part-1";
import { useLearningObjectFormPart2 } from "./use-part-2";

/** Everything LearningObjectForm shows and does, from its hooks in their original order. */
export function useView(props: Props) {
  const part1 = useLearningObjectFormPart1(props);
  const part2 = useLearningObjectFormPart2({ ...part1 });
  return { ...part1, ...part2 };
}

export type View = ReturnType<typeof useView>;

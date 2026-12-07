/** CreativeArtifacts's hooks, composed in their original order. */
import type { Props } from "./props";
import { useCreativeArtifactsPart1 } from "./use-part-1";
import { useCreativeArtifactsPart2 } from "./use-part-2";

/** Everything CreativeArtifacts shows and does, from its hooks in their original order. */
export function useView(props: Props) {
  const part1 = useCreativeArtifactsPart1(props);
  const part2 = useCreativeArtifactsPart2({ ...part1 });
  return { ...part1, ...part2 };
}

export type View = ReturnType<typeof useView>;

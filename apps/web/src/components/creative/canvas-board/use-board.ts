/** The canvas board's hooks, composed in their fixed order. */
import type { BoardProps } from "./props";
import { useBoardPart1 } from "./use-board-1";
import { useBoardPart2 } from "./use-board-2";
import { useBoardPart3 } from "./use-board-3";
import { useBoardPart4 } from "./use-board-4";
import { useBoardPart5 } from "./use-board-5";

/** Everything the board shows and does, from its hooks in their fixed order. */
export function useBoard(props: BoardProps) {
  const part1 = useBoardPart1(props);
  const part2 = useBoardPart2({ ...part1 });
  const part3 = useBoardPart3({ ...part1, ...part2 });
  const part4 = useBoardPart4({ ...part1, ...part2, ...part3 });
  const part5 = useBoardPart5({ ...part1, ...part2, ...part3, ...part4 });
  return { ...part1, ...part2, ...part3, ...part4, ...part5 };
}

export type CanvasBoardView = ReturnType<typeof useBoard>;

// The creative texts (`t("creative.…")`), in parts of neighbouring sections; this index puts them together in the
// English key order, which every language's folder repeats. The Creative Space: boards, spaces, rooms and the
// canvas.
import board from "./board";
import spaces from "./spaces";
import rooms from "./rooms";
import canvas from "./canvas";

export default { ...board, ...spaces, ...rooms, ...canvas } as const;

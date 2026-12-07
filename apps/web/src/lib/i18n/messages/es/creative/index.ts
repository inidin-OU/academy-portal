// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import board from "./board";
import spaces from "./spaces";
import rooms from "./rooms";
import canvas from "./canvas";

export default { ...board, ...spaces, ...rooms, ...canvas } as const;

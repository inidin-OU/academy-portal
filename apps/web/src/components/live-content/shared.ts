"use client";

/** What the live content views share: the live board (browser only), its save delay and the room's actions. */
import dynamic from "next/dynamic";
import type { api } from "@/lib/api";

/** The live whiteboard, loaded in the browser only (it draws on a canvas). */
export const LiveBoard = dynamic(() => import("../whiteboard/live-board"), { ssr: false });
/** How long a board waits after a change before it is saved. */
export const SAVE_BOARD_AFTER_MS = 2000;

/** The live session's actions, as the room hands them down. */
export type Live = ReturnType<typeof api.live>;

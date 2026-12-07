/** What the git repository browser's tabs share. */

/**
 * A repository in the portal (ADR 0203): its files at a branch or tag, the history as a graph with
 * each commit's diff, its branches and tags, downloads, and commits and branches made by click.
 */

export type Tab = "files" | "history" | "branches";
/** A change being made: the file, its new text, or its removal. */
export type Edit = { path: string; text: string; isNew: boolean; remove?: boolean };
export const short = (sha: string) => sha.slice(0, 7);

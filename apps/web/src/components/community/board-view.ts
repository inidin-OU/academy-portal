/** Shared board views and whether an area accepts community posts. */
"use client";

import type { CommunityArea } from "@academy/contracts";

/** Available sort and filter views for the community topic list. */
export type View = "latest" | "popular" | "unanswered" | "unread";

/** Where one may open a topic: areas open to new topics from this person. */
export const postable = (areas: CommunityArea[]) => areas.filter((a) => a.canPost && !a.archived && !a.mutedUntil);

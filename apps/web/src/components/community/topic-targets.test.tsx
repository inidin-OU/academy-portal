/** Verifies which areas can be used to open a topic from the community board. */
import type { CommunityArea } from "@academy/contracts";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { postable } from "./board";
import { Topics } from "./topics";

const open: CommunityArea = {
  id: "general",
  kind: "general",
  title: "General",
  description: "",
  moderatorsPost: false,
  questions: false,
  archived: false,
  classId: null,
  spaceId: null,
  topics: 0,
  unread: 0,
  canPost: true,
  canModerate: false,
  mutedUntil: null,
};
const closed = [
  { ...open, id: "readonly", canPost: false },
  { ...open, id: "archived", archived: true },
  { ...open, id: "muted", mutedUntil: "2099-01-01T00:00:00Z" },
];

function renderTopics(area: CommunityArea | null, areas: CommunityArea[]) {
  return renderToStaticMarkup(
    h(
      I18nProvider,
      null,
      h(Topics, {
        token: "fixture",
        area,
        areas,
        query: "",
        view: "latest",
        onOpen() {},
        onChanged() {},
      }),
    ),
  );
}

it("keeps writable topic targets in board order", () => {
  const second = { ...open, id: "second" };
  expect(postable([second, ...closed, open])).toEqual([second, open]);
});

it("shows the new topic action only for a writable area in the current view", () => {
  expect(renderTopics(null, [...closed, open])).toContain("New topic");
  expect(renderTopics(null, closed)).not.toContain("New topic");
  for (const area of closed) expect(renderTopics(area, [area, open])).not.toContain("New topic");
  expect(renderTopics(open, [open])).toContain("New topic");
});

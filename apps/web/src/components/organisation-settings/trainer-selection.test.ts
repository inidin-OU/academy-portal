// A refreshed organisation view can remove an option while the administrator still has an unsaved draft.
import { expect, it } from "vitest";
import { eligibleTrainerIds } from "./common";

it("keeps the draft order of selectable trainers when a refresh removes an intervening profile", () => {
  const options = [{ id: "alice" }, { id: "zoe" }];
  expect(eligibleTrainerIds(["zoe", "former", "alice"], options)).toEqual(["zoe", "alice"]);
  expect(eligibleTrainerIds(["zoe", "former"], [])).toEqual([]);
});

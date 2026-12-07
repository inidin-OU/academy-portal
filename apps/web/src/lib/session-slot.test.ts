import { afterEach, describe, expect, it } from "vitest";
import {
  deviceZone,
  freeSlot,
  isSessionHandle,
  sessionHeaders,
  setUsedSlots,
  slotOfHandle,
  SLOT_HEADER,
  ZONE_HEADER,
} from "./session-slot";

describe("the session cookie's handle (ADR 0371)", () => {
  afterEach(() => setUsedSlots([]));

  it("tells a handle from a token", () => {
    expect(isSessionHandle("cs.3")).toBe(true);
    expect(slotOfHandle("cs.3")).toBe(3);
    expect(isSessionHandle("eyJ.a.b")).toBe(false);
    expect(slotOfHandle("cs.10")).toBeNull();
    expect(isSessionHandle(null)).toBe(false);
  });

  it("names the lowest slot no signed-in account uses", () => {
    expect(freeSlot()).toBe(0);
    setUsedSlots([0, 1, 3]);
    expect(freeSlot()).toBe(2);
    // The device's time zone goes with every call (ADR 0535).
    const zone = deviceZone();
    expect(zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(sessionHeaders("cs.0")).toEqual({ authorization: "Bearer cs.0", [SLOT_HEADER]: "2", [ZONE_HEADER]: zone });
    expect(sessionHeaders(null)).toEqual({ [SLOT_HEADER]: "2", [ZONE_HEADER]: zone });
  });
});

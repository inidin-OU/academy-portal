import { describe, expect, it } from "vitest";
import { parseTopic, topics } from "./realtime";
import { isEventType, topicFor } from "./events";

const T = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";

describe("parseTopic", () => {
  it("parses tenant-scoped topics", () => {
    expect(parseTopic(topics.activity(T))).toEqual({ tenantId: T, kind: "activity" });
    expect(parseTopic(topics.user(T, U))).toEqual({ tenantId: T, kind: "user", id: U });
    expect(parseTopic(topics.course(T, U))).toEqual({ tenantId: T, kind: "course", id: U });
    expect(parseTopic(topics.session(T, U))).toEqual({ tenantId: T, kind: "session", id: U });
    expect(parseTopic(topics.hub(T, U))).toEqual({ tenantId: T, kind: "hub", id: U });
  });

  it("rejects malformed or unscoped topics", () => {
    expect(parseTopic("activity")).toBeNull();
    expect(parseTopic(`tenant:${T}/admin`)).toBeNull();
    expect(parseTopic(`tenant:${T}/activity/extra`)).toBeNull();
    expect(parseTopic(`tenant:*/activity`)).toBeNull();
  });
});

describe("event registry", () => {
  it("maps every event type to a topic", () => {
    expect(topicFor("course.published")).toBe("content.v1");
    expect(isEventType("course.published")).toBe(true);
    expect(isEventType("nope")).toBe(false);
  });
});

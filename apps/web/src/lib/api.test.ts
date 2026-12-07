// The web client's request paths and retry behaviour for operations that can incur a charge.
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

/** The paths the client asks for, with a fetch that answers every call with an empty list. */
function stubFetch(): string[] {
  const paths: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    paths.push(new URL(input).pathname);
    return new Response(JSON.stringify({ courses: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return paths;
}

afterEach(() => vi.unstubAllGlobals());

describe("course lists", () => {
  // Renaming the owned courses' path once moved My courses with it, and the list stayed empty.
  it("My courses asks for the learner's courses, not the courses they own", async () => {
    const paths = stubFetch();
    await api.myCourses("t");
    await api.myOwnedCourses("t");
    expect(paths).toEqual(["/v1/me/courses", "/v1/me/owned-courses"]);
  });
});

describe("slide picture generation", () => {
  it("sends one request even when the response is lost immediately", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("Connection closed"));
    vi.stubGlobal("fetch", fetch);
    await expect(api.generateSlideImage("t", "example", { prompt: "A pear tree" })).rejects.toThrow(
      "Connection closed",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

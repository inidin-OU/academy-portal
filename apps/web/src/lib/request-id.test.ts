import { describe, expect, it } from "vitest";
import { requestIdHeader } from "./request-id";

describe("the request id passed on to the API", () => {
  const incoming = (value: string | null) => ({ get: () => value });

  it("passes on nginx's id", () => {
    expect(requestIdHeader(incoming("0123456789abcdef0123456789abcdef"))).toEqual({
      "x-request-id": "0123456789abcdef0123456789abcdef",
    });
  });

  it("leaves out a missing or malformed one", () => {
    expect(requestIdHeader(incoming(null))).toEqual({});
    expect(requestIdHeader(incoming("short"))).toEqual({});
    expect(requestIdHeader(incoming("bad id\nwith a line break"))).toEqual({});
  });
});

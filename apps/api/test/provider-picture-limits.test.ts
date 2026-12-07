/** Byte budgets at the shared HTTP reader and at the Base64-to-image boundary. */
import { describe, expect, it, vi } from "vitest";
import { providerBytes } from "../src/integrations/http.js";
import { decodeProviderPicture } from "../src/integrations/images.js";

/** A pull-driven response whose cancellation is observable before further bytes are requested. */
function reply(parts: string[], declared?: string) {
  let index = 0;
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const part = parts[index++];
        if (part === undefined) controller.close();
        else controller.enqueue(new TextEncoder().encode(part));
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  return { res: new Response(stream, { headers: declared ? { "content-length": declared } : {} }), cancel };
}

describe("provider picture limits", () => {
  it("accepts a response ending on the last allowed byte", async () => {
    const { res, cancel } = reply(["ab", "cd"]);
    expect(await providerBytes("Pictures", res, 4)).toEqual(Buffer.from("abcd"));
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each([undefined, "2", "10"])("cancels a response outside the byte budget (length %s)", async (length) => {
    const { res, cancel } = reply(["ab", "cd", "ef"], length);
    await expect(providerBytes("Pictures", res, 3)).rejects.toMatchObject({ provider: "Pictures", status: 413 });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("counts decoded image bytes at the padding boundary", () => {
    expect(decodeProviderPicture("Pictures", "YWI=", 2)).toEqual(Buffer.from("ab"));
    expect(() => decodeProviderPicture("Pictures", "YWJj", 2)).toThrow(expect.objectContaining({ status: 413 }));
    expect(() => decodeProviderPicture("Pictures", null, 2)).toThrow(expect.objectContaining({ status: 502 }));
  });
});

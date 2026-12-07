import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyCreativeBoard, type CreativeBoardElement, type CreativeBoardState } from "@academy/contracts";
const mock = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("./api", () => ({
  api: {
    creative: (token: string) => ({
      board: () => mock.read(token),
      updateBoard: (_s: string, _a: string, body: unknown) => mock.write(token, body),
    }),
  },
  ApiRequestError: class extends Error {
    constructor(public status: number) {
      super("test");
    }
  },
}));
import { ApiRequestError } from "./api";
import { CreativeBoardProvider, type BoardView } from "./creative-board";
const e = (id: string, version = 1): CreativeBoardElement => ({
  id,
  type: "rectangle",
  version,
  versionNonce: 1,
  isDeleted: false,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
});
const response = (elements: CreativeBoardElement[], revision = 2): CreativeBoardState => ({
  scene: { ...emptyCreativeBoard(), elements },
  revision,
  title: "Shared",
  editable: true,
  conflicts: [],
});
let provider: CreativeBoardProvider | undefined;
afterEach(() => {
  provider?.destroy();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
async function setup() {
  vi.stubGlobal("window", new EventTarget());
  mock.read.mockResolvedValue(response([], 1));
  let latest: BoardView | undefined;
  provider = new CreativeBoardProvider("first", "space", "artifact", (s) => (latest = s));
  await vi.waitFor(() => expect(latest?.ready).toBe(true), { timeout: 10000 });
  return { p: provider, state: () => latest! };
}
describe("Creative board recovery", () => {
  it("keeps newer in-flight strokes pending and does not turn unseen remote elements into deletions", async () => {
    const a = e("local"),
      newer = e("local", 2),
      remote = e("remote");
    let acknowledge!: (s: CreativeBoardState) => void;
    mock.write
      .mockImplementationOnce(() => new Promise((r) => (acknowledge = r)))
      .mockResolvedValue(response([newer, remote], 4));
    const { p, state } = await setup();
    p.change([a], {});
    await vi.waitFor(() => expect(mock.write).toHaveBeenCalledTimes(1), { timeout: 10000 });
    mock.read.mockResolvedValue(response([remote], 2));
    p.setToken("replacement");
    await vi.waitFor(() => expect(state().scene.elements.some((e) => e.id === "remote")).toBe(true), {
      timeout: 10000,
    });
    p.change([newer], {});
    expect(state().scene.elements.find((e) => e.id === "remote")?.isDeleted).toBe(false);
    acknowledge(response([a], 2));
    await vi.waitFor(() => expect(mock.write).toHaveBeenCalledTimes(2), { timeout: 10000 });
    expect(mock.write.mock.calls[1]![1].elements).toEqual([newer]);
    await vi.waitFor(() => expect(state().pending).toBe(false), { timeout: 10000 });
    expect(p.scene.elements).toHaveLength(2);
  });
  it("retains a failed batch for retry across token changes and stops writes after revocation", async () => {
    mock.write
      .mockRejectedValueOnce(new ApiRequestError(503, "unavailable", "test"))
      .mockResolvedValue(response([e("keep")], 2));
    const { p, state } = await setup();
    p.change([e("keep")], {});
    await vi.waitFor(() => expect(state().status).toBe("offline"), { timeout: 10000 });
    expect(state().pending).toBe(true);
    p.setToken("replacement");
    await vi.waitFor(() => expect(state().pending).toBe(false), { timeout: 10000 });
    expect(mock.write.mock.calls[1]![1]).toEqual(mock.write.mock.calls[0]![1]);
    mock.read.mockRejectedValue(new ApiRequestError(403, "forbidden", "test"));
    p.setToken("revoked");
    await vi.waitFor(() => expect(state().status).toBe("blocked"), { timeout: 10000 });
    p.change([e("forbidden")], {});
    expect(p.scene.elements.some((e) => e.id === "forbidden")).toBe(false);
    expect(state().editable).toBe(false);
  });
});

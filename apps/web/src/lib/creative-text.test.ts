import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
const mock = vi.hoisted(() => ({ session: vi.fn(), update: vi.fn() }));
vi.mock("./api", () => ({
  api: {
    creative: (token: string) => ({
      textSession: () => mock.session(token),
      updateText: (_s: string, _a: string, body: unknown) => mock.update(token, body),
    }),
  },
  ApiRequestError: class extends Error {
    constructor(public status: number) {
      super("test");
    }
  },
}));
import { ApiRequestError } from "./api";
import { CreativeTextProvider, type CreativeTextState } from "./creative-text";
class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(_url: string) {
    Socket.all.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(_data: string) {}
  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1000 });
  }
  state(doc: Y.Doc) {
    this.onmessage?.({
      data: JSON.stringify({
        op: "state",
        revision: 2,
        editable: true,
        title: "Shared",
        text: null,
        update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
        vector: Buffer.from(Y.encodeStateVector(doc)).toString("base64"),
      }),
    });
  }
}
let provider: CreativeTextProvider | undefined, source: Y.Doc | undefined;
afterEach(() => {
  provider?.destroy();
  source?.destroy();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  Socket.all = [];
});
async function setup() {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("WebSocket", Socket);
  mock.session.mockResolvedValue({
    ticket: "one-use",
    socketUrl: "ws://localhost/text",
    expiresAt: new Date().toISOString(),
  });
  source = new Y.Doc();
  source.getText("text").insert(0, "Start. ");
  let latest: CreativeTextState | undefined;
  provider = new CreativeTextProvider("first", "space", "artifact", (s) => (latest = s));
  await vi.waitFor(() => expect(Socket.all.length).toBe(1), { timeout: 10000 });
  Socket.all[0]!.state(source);
  return { provider, source, state: () => latest! };
}
describe("Creative text recovery", () => {
  it("keeps the same document and pending changes across a token replacement until the commit acknowledgement", async () => {
    let acknowledge!: (ack: unknown) => void;
    mock.update.mockImplementation(() => new Promise((r) => (acknowledge = r)));
    const { provider: p, source: server, state } = await setup(),
      doc = p.doc;
    p.text.insert(p.text.length, "Local. ");
    await vi.waitFor(() => expect(mock.update).toHaveBeenCalledOnce(), { timeout: 10000 });
    p.setToken("replacement");
    await vi.waitFor(() => expect(Socket.all.length).toBe(2), { timeout: 10000 });
    server.getText("text").insert(0, "Remote. ");
    Socket.all[1]!.state(server);
    expect(p.doc).toBe(doc);
    expect(p.value).toContain("Local.");
    expect(p.value).toContain("Remote.");
    expect(state().pending).toBe(true);
    acknowledge({ revision: 3, vector: "AA==", requestId: "ack" });
    await vi.waitFor(() => expect(state().pending).toBe(false), { timeout: 10000 });
    expect(mock.session.mock.calls.at(-1)?.[0]).toBe("replacement");
  });
  it("retries the same update after an uncertain server response and never treats a failed save as acknowledged", async () => {
    mock.update
      .mockRejectedValueOnce(new ApiRequestError(503, "creative_busy", "test"))
      .mockResolvedValue({ revision: 3, vector: "AA==", requestId: "ack" });
    const { provider: p, source: server, state } = await setup();
    p.text.insert(0, "Keep. ");
    await vi.waitFor(() => expect(state().status).toBe("offline"), { timeout: 10000 });
    const first = mock.update.mock.calls[0]![1];
    expect(state().pending).toBe(true);
    p.setToken("replacement");
    await vi.waitFor(() => expect(Socket.all.length).toBe(2), { timeout: 10000 });
    Socket.all[1]!.state(server);
    await vi.waitFor(() => expect(state().pending).toBe(false), { timeout: 10000 });
    expect(mock.update.mock.calls[1]![1]).toEqual(first);
    expect(p.value).toContain("Keep.");
  });
});

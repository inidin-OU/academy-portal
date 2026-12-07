import { describe, expect, it } from "vitest";
import { meshRtcConfiguration } from "./mesh";

/** Peer to peer only through our own TURN server (ADR 0334, LR3). */
describe("meshRtcConfiguration", () => {
  it("takes relayed candidates only, through the TURN servers the API named", () => {
    const config = meshRtcConfiguration([
      {
        urls: ["turns:turn.academy.test:5349?transport=tcp", "turn:turn.academy.test:3478"],
        username: "1:u",
        credential: "c",
      },
    ]);
    expect(config).toEqual({
      iceTransportPolicy: "relay",
      iceServers: [
        {
          urls: ["turns:turn.academy.test:5349?transport=tcp", "turn:turn.academy.test:3478"],
          username: "1:u",
          credential: "c",
        },
      ],
    });
  });

  it("never asks a STUN server", () => {
    const config = meshRtcConfiguration([
      { urls: "stun:stun.l.google.com:19302" },
      { urls: ["stun:stun.example.net", "turn:turn.academy.test:3478"] },
    ]);
    expect(config.iceTransportPolicy).toBe("relay");
    expect(config.iceServers).toEqual([{ urls: ["turn:turn.academy.test:3478"] }]);
    expect(meshRtcConfiguration([]).iceServers).toEqual([]);
  });
});

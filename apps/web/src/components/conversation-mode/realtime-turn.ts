/** Real-time recognition of one turn over the relay: a plain class without React, opened and closed per turn. */
import type { RealtimeSessionView } from "@academy/contracts";
import { pcm16, RelaySocket, resample } from "@/lib/relay-client";

/**
 * Real-time recognition of one turn (ADR 0202), through our relay (ADR 0334): the browser talks
 * only to the relay node, which holds the connection to Mistral. 16 kHz PCM goes in as it is
 * spoken, text comes back as it is recognised.
 */
export class RealtimeTurn {
  private socket: RelaySocket;
  private text = "";
  private finished: Promise<string>;
  private started = Date.now();

  constructor(
    private readonly session: RealtimeSessionView,
    onText: (text: string) => void,
  ) {
    let resolveDone!: (t: string) => void;
    this.finished = new Promise((r) => (resolveDone = r));
    this.socket = new RelaySocket(session, {
      onEvent: (e) => {
        if (e.type === "transcription.text.delta" && typeof e.text === "string") {
          this.text += e.text;
          onText(this.text);
        } else if (e.type === "transcription.done") {
          this.text = typeof e.text === "string" ? e.text : this.text;
          resolveDone(this.text.trim());
          this.socket.close();
        }
      },
      onClose: () => resolveDone(this.text),
    });
    this.socket.ready.catch(() => resolveDone(""));
  }

  push(frame: Float32Array, rate: number) {
    this.socket.sendAudio(pcm16(resample(frame, rate, this.session.sampleRate)));
  }

  /** The whole turn's text (empty when it failed: the recorded audio is recognised instead). */
  async end(): Promise<{ text: string; seconds: number }> {
    try {
      await Promise.race([this.socket.ready, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 3000))]);
      this.socket.send({ type: "input_audio.end" });
      const text = await Promise.race([this.finished, new Promise<string>((r) => setTimeout(() => r(""), 5000))]);
      return { text: text.trim(), seconds: (Date.now() - this.started) / 1000 };
    } catch {
      this.socket.close();
      return { text: "", seconds: (Date.now() - this.started) / 1000 };
    }
  }

  close() {
    this.socket.close();
  }
}

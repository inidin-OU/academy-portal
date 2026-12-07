// The conversation mode's live conversation (ADR 0235): what goes to the relay when a session opens.
import type { RelaySocket } from "@/lib/relay-client";

/** An empty practice conversation opened by the partner: the opener as the person's message, then the answer. */
export function openRelay(relay: RelaySocket, opener: string) {
  relay.send({
    type: "conversation.item.create",
    item: { type: "message", role: "user", content: [{ type: "input_text", text: opener }] },
  });
  relay.send({ type: "response.create" });
  return opener;
}

import { describe, expect, it } from "vitest";
import { SPOKEN_MAX, spokenText } from "./spoken-text";

describe("an AI's answer as text to read aloud", () => {
  it("drops markdown, code and citation marks", () => {
    expect(
      spokenText(
        "## Dienste\n- **ClusterIP** nur intern [1]\n- [NodePort](https://k8s.io) auf jedem Knoten\n```yaml\nkind: Service\n```",
      ),
    ).toBe("Dienste\nClusterIP nur intern \nNodePort auf jedem Knoten");
  });

  it("cuts long answers at a sentence's end", () => {
    const long = "Ein Satz. ".repeat(600);
    const spoken = spokenText(long);
    expect(spoken.length).toBeLessThanOrEqual(SPOKEN_MAX);
    expect(spoken.endsWith(".")).toBe(true);
  });
});

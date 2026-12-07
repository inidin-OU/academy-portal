import { describe, expect, it } from "vitest";
import { splitSentences } from "./rich-line";

describe("setup steps that read well", () => {
  it("keeps the first sentence as the step and the rest as its second line", () => {
    expect(
      splitSentences("Download the app package and upload it. After changes here, upload the new package."),
    ).toEqual(["Download the app package and upload it.", "After changes here, upload the new package."]);
    expect(splitSentences("Set the Application ID URI to:")).toEqual(["Set the Application ID URI to:", ""]);
  });

  it("doesn't split inside abbreviations, numbers or click paths", () => {
    expect(splitSentences("Use version 1.0.7 → Manage apps → Upload.")).toEqual([
      "Use version 1.0.7 → Manage apps → Upload.",
      "",
    ]);
    expect(splitSentences("e.g. the pricing tier F0 is free")).toEqual(["e.g. the pricing tier F0 is free", ""]);
    expect(splitSentences("Add a chat app, e.g. Microsoft Teams. Then save.")).toEqual([
      "Add a chat app, e.g. Microsoft Teams.",
      "Then save.",
    ]);
    expect(splitSentences("Ein Kanal, z. B. Teams, reicht. Dann speichern.")).toEqual([
      "Ein Kanal, z. B. Teams, reicht.",
      "Dann speichern.",
    ]);
  });

  it("works in the portal's other languages", () => {
    expect(splitSentences("Laden Sie das Paket hoch. Danach „Speichern“ wählen.")[1]).toBe(
      "Danach „Speichern“ wählen.",
    );
    expect(splitSentences("Ouvrez Entra ID. Ensuite, ajoutez la portée.")[1]).toBe("Ensuite, ajoutez la portée.");
    expect(splitSentences("Avage Entra ID. Seejärel lisage ulatus.")[1]).toBe("Seejärel lisage ulatus.");
  });
});

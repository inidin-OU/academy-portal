import { describe, expect, it } from "vitest";
import en from "@/lib/i18n/messages/en";
import { format } from "@/lib/i18n/format";
import { lifecycleState, stateLines } from "./settings-nav";
import { certificateOf } from "./settings-state";

// The English catalog, as the page's t() reads it.
const t = (key: string, values?: Record<string, string | number>) => {
  const text = key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], en);
  if (typeof text !== "string") throw new Error(`no text ${key}`);
  return format("en", text, values);
};

const translation = (target: string, status: "queued" | "running" | "done" | "failed") => ({
  id: target + status,
  sourceCourseId: "c1",
  targetCourseId: null,
  targetTitle: null,
  target,
  status,
  error: null,
  createdAt: "2026-12-01T12:00:00Z",
  updatedAt: "2026-12-01T12:00:00Z",
});

describe("course settings side list", () => {
  it("names nothing it has not read", () => {
    expect(stateLines({}, { t })).toEqual({});
  });

  it("says each part's state", () => {
    const lines = stateLines(
      {
        material: { kitVersionId: "k1", title: "Python starter", totalCents: null, currency: "eur" },
        certificate: "organisation",
        translations: [translation("de", "done"), translation("fr", "done"), translation("de", "done")],
        tutor: { connected: true, enabled: true, language: "en" },
        exports: [
          { id: "x1", createdAt: "2026-12-01T12:00:00Z", revokedAt: null, launches: 3 },
          { id: "x2", createdAt: "2026-12-01T12:00:00Z", revokedAt: "2026-12-01T13:00:00Z", launches: 0 },
        ],
        downloads: { downloads: null, organisation: true },
      },
      { t },
    );
    expect(lines).toEqual({
      material: "Kit: Python starter",
      certificate: "The organisation's certificate",
      translate: "Translated into DE, FR",
      tutor: "On · EN",
      export: "1 cmi5 package · Downloads allowed",
    });
  });

  it("says what is missing or still running", () => {
    expect(
      stateLines(
        {
          material: null,
          certificate: "standard",
          translations: [translation("it", "running"), translation("es", "failed")],
          tutor: { connected: false, enabled: true, language: "de" },
          exports: [],
          downloads: { downloads: false, organisation: true },
        },
        { t },
      ),
    ).toEqual({
      material: "No kit chosen",
      certificate: "Standard certificate",
      translate: "Translation running",
      tutor: "LiveAvatar not connected",
      export: "No cmi5 package · No downloads",
    });
    expect(stateLines({ translations: [], tutor: { connected: true, enabled: false, language: "de" } }, { t })).toEqual(
      { translate: "Not translated yet", tutor: "Off" },
    );
  });

  it("names what it could read of the exports", () => {
    expect(stateLines({ exports: [] }, { t })).toEqual({ export: "No cmi5 package" });
    expect(stateLines({ downloads: { downloads: true, organisation: false } }, { t })).toEqual({
      export: "Downloads allowed",
    });
  });

  it("picks the course's certificate, else the organisation's, else the standard", () => {
    expect(certificateOf([{ course: null }, { course: { id: "c1" } }], "c1")).toBe("course");
    expect(certificateOf([{ course: null }, { course: { id: "c2" } }], "c1")).toBe("organisation");
    expect(certificateOf([{ course: { id: "c2" } }], "c1")).toBe("standard");
  });
});

describe("the status part (ADR 0566)", () => {
  it("says archived before paused, and paused before published", () => {
    expect(lifecycleState({ status: "archived", deactivatedAt: "2026-12-04T08:00:00Z" })).toBe("archived");
    expect(lifecycleState({ status: "published", deactivatedAt: "2026-12-04T08:00:00Z" })).toBe("deactivated");
    expect(lifecycleState({ status: "published", deactivatedAt: null })).toBe("published");
    expect(lifecycleState({ status: "draft" })).toBe("draft");
    for (const state of ["archived", "deactivated", "published", "draft"])
      expect(t(`courseLifecycle.meta.${state}`)).toBeTruthy();
  });
});

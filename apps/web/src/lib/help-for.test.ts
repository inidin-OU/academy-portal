import { describe, expect, it } from "vitest";
import { helpFor, topicTab } from "./help-for";

const learner = { teaches: false, manages: false };
const trainer = { teaches: true, manages: false };
const admin = { teaches: true, manages: true };

describe("help for the open screen", () => {
  it("finds the page by the longest address the path lies under", () => {
    expect(helpFor("/premium", learner)).toBe("/help#pro");
    expect(helpFor("/courses/abc/lessons/1", learner)).toBe("/help#course");
    expect(helpFor("/help/tickets", learner)).toBe("/help#tickets");
    expect(helpFor("/mentor/memory", learner)).toBe("/help#companion-memory");
    expect(helpFor("/nowhere", learner)).toBeNull();
  });

  it("points every screen that shows the mascot, or its settings, to its page (ADR 0365, 0368, 0370, 0373)", () => {
    // The lesson with the AI tab's figure, not My learning, though the addresses start alike.
    expect(helpFor("/learn/course-1/lesson-1", learner)).toBe("/help#lesson");
    expect(helpFor("/learning", learner)).toBe("/help#my-learning");
    // The run of days with its cheer.
    expect(helpFor("/insights", learner)).toBe("/help#my-insights");
    expect(helpFor("/certificates/abc", learner)).toBe("/help#certificates");
    expect(helpFor("/mentor/memory", learner)).toBe("/help#companion-memory");
    // Trainers' AI tools with the area's portrait.
    expect(helpFor("/creative/room-1", trainer)).toBe("/help#creative-rooms");
    expect(helpFor("/presentations", trainer)).toBe("/help#presentations");
    // The organisation's choice and its own set; the Teams app's icons.
    expect(helpFor("/admin/organisation", admin, "#mascot")).toBe("/help#organisation-mascot");
    expect(helpFor("/admin/integrations", admin, "#chat")).toBe("/help#msteams");
  });

  it("takes the handbook of one's role where the screen differs for it", () => {
    expect(helpFor("/creative/room-1", learner)).toBe("/help#creative-space");
    expect(helpFor("/creative/room-1", trainer)).toBe("/help#creative-rooms");
    expect(helpFor("/inbox", trainer)).toBe("/help#trainer-inbox");
    expect(helpFor("/analytics", trainer)).toBe("/help#insights");
    expect(helpFor("/analytics/course-1", trainer)).toBe("/help#course-insights");
    expect(helpFor("/admin/sign-in", admin)).toBe("/help#company-sign-in");
  });

  it("never points to a handbook the person doesn't have", () => {
    // A learner on a management screen gets no button rather than a page the help can't open.
    expect(helpFor("/admin/compliance", learner)).toBeNull();
    expect(helpFor("/my-team", learner)).toBeNull();
    expect(helpFor("/author", learner)).toBeNull();
    // HR, accounting and team leads count as managing: their pages open.
    expect(helpFor("/admin/compliance", { teaches: false, manages: true })).toBe("/help#mandatory-trainings");
    expect(helpFor("/my-team", { teaches: false, manages: true })).toBe("/help#my-team");
    expect(helpFor("/admin/sales", { teaches: false, manages: true })).toBe("/help#sales");
  });

  it("goes to the open tab's own page or part of a page", () => {
    expect(helpFor("/admin/integrations", admin)).toBe("/help#integrations/ai");
    expect(helpFor("/admin/integrations", admin, "#chat")).toBe("/help#msteams");
    expect(helpFor("/admin/integrations", admin, "#hr")).toBe("/help#hr-systems");
    expect(helpFor("/admin/integrations", admin, "#developers")).toBe("/help#integrations/ai-assistants-mcp");
    expect(helpFor("/admin/sales", admin, "#vouchers")).toBe("/help#vouchers");
    expect(helpFor("/admin/organisation", admin, "#profile")).toBe("/help#organisation/profile");
    expect(helpFor("/admin/organisation", admin, "#profile/branding")).toBe("/help#organisation/portal-look");
    expect(helpFor("/admin/organisation", admin, "#profile/general")).toBe("/help#organisation/general");
    expect(helpFor("/admin/organisation", admin, "#certificate")).toBe("/help#organisation/certificate-template");
    expect(helpFor("/admin/integrations", admin, "#ai/providers")).toBe(
      "/help#integrations/ai-providers-and-tasks-the-overview",
    );
    // A sub-tab without an entry of its own takes its tab's.
    expect(helpFor("/admin/integrations", admin, "#ai/learners")).toBe("/help#integrations/ai");
    expect(helpFor("/account", learner, "#security")).toBe("/help#account/sign-in--security");
    expect(helpFor("/admin/organisation", admin, "#mascot")).toBe("/help#organisation-mascot");
    expect(helpFor("/author/course-1", trainer, "#settings")).toBe("/help#course-settings");
    expect(helpFor("/author/course-1", trainer)).toBe("/help#course-overview");
    expect(helpFor("/author", trainer)).toBe("/help#courses");
    expect(helpFor("/analytics/course-1", trainer, "#ratings")).toBe("/help#ratings");
    expect(helpFor("/analytics/course-1", trainer, "#videos")).toBe("/help#course-insights");
    expect(helpFor("/account", learner, "#assistants")).toBe("/help#assistants");
    expect(helpFor("/admin/knowledge", admin)).toBe("/help#knowledge-sources");
    expect(helpFor("/presentations", trainer)).toBe("/help#presentations");
    expect(helpFor("/presentations/deck-1", trainer)).toBe("/help#presentation-editor");
    expect(helpFor("/admin/knowledge", admin, "#connectors")).toBe("/help#knowledge-connectors");
    expect(helpFor("/admin/knowledge", admin, "#access")).toBe("/help#knowledge-access");
    expect(helpFor("/knowledge-uploads", admin)).toBe("/help#knowledge-uploads");
    expect(helpFor("/knowledge-uploads", trainer)).toBe("/help#upload-files");
  });

  it("goes to the open sub-tab's own page, else to its tab's", () => {
    // The whole hash, tab and sub-tab (the header's button and the page's guide pass it as it is).
    expect(helpFor("/admin/organisation", admin, "#profile/page")).toBe("/help#organisation/public-page");
    expect(helpFor("/admin/organisation", admin, "#profile/legal")).toBe("/help#organisation/legal-texts");
    expect(helpFor("/admin/organisation", admin, "#profile/domain")).toBe("/help#organisation/own-domain");
    // A sub-tab without an entry of its own takes its tab's.
    expect(helpFor("/admin/organisation", admin, "#profile/unknown")).toBe("/help#organisation/profile");
    expect(helpFor("/admin/integrations", admin, "#hr/evidence")).toBe("/help#hr-systems");
    // A sub-tab chosen before the address named its tab stands alone; its one entry counts.
    expect(helpFor("/admin/organisation", admin, "#page")).toBe("/help#organisation/public-page");
    expect(helpFor("/admin/integrations", admin, "#providers")).toBe(
      "/help#integrations/ai-providers-and-tasks-the-overview",
    );
    // Not a sub-tab of the screen: the screen's page.
    expect(helpFor("/admin/organisation", admin, "#nothing")).toBe("/help#organisation");
    // No topic in the address: the profile the page shows, as its own guide says.
    expect(helpFor("/admin/organisation", admin)).toBe("/help#organisation/profile");
  });
});

describe("the open topic of an administration page with its tab", () => {
  it("keeps the tab the address names after the topic", () => {
    expect(topicTab("profile", "profile/page")).toBe("profile/page");
    expect(topicTab("profile", "profile")).toBe("profile");
  });

  it("puts a tab that stands alone under the open topic", () => {
    // /admin/organisation without a hash shows Profile; choosing Public page writes #page.
    expect(topicTab("profile", "page")).toBe("profile/page");
    expect(helpFor("/admin/organisation", admin, topicTab("profile", "page"))).toBe("/help#organisation/public-page");
  });

  it("takes the topic where the address names another or none", () => {
    expect(topicTab("profile", "")).toBe("profile");
    expect(topicTab("profile", "other/page")).toBe("profile");
    // A page without topics takes the hash as it is.
    expect(topicTab("", "ai/providers")).toBe("ai/providers");
    expect(topicTab("", "")).toBe("");
  });
});

/**
 * Topic kits (ADR 0179): the shared, checked layer of the project courses. A topic has a graph of
 * observable competencies; blocks teach them, in versions (content version for one runtime version)
 * and variants, each with its own check state; module templates group blocks into a section with a
 * final task; project templates carry a spec, milestones and acceptance tests; a course pins a
 * composition of approved versions, so a later version never changes it unasked.
 */

export * from "./kits/base";
export * from "./kits/blocks";
export * from "./kits/views";
export * from "./kits/factory";
export * from "./kits/planning";
export * from "./kits/sources";

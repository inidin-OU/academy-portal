/**
 * Templates for the canvas (ADR 0117): a row of sheets, one per step of a way of working, each with
 * a guiding question and the tiles of the portal that fit the step (notes, text, tables, files,
 * code, Mermaid, diagrams, colours and fonts). Texts are kept here in every language of the portal.
 */
export type { Kind, Step, Template, Text, Who } from "./canvas-templates/common";
import { templates1 } from "./canvas-templates/part-1";
import { templates2 } from "./canvas-templates/part-2";
import { templates3 } from "./canvas-templates/part-3";
import { templates4 } from "./canvas-templates/part-4";
import { templates5 } from "./canvas-templates/part-5";
import type { Template } from "./canvas-templates/common";

/** Every template, in the order the picker shows them. */
export const TEMPLATES: Template[] = [...templates1, ...templates2, ...templates3, ...templates4, ...templates5];

/** Public entry point for displaying a saved creative version in its read-only viewer. */
"use client";

import type { ComponentProps } from "react";
import { StaticDoc } from "./canvas-doc";
import { CreativeVersionBody } from "./version-body";

/** Displays a saved version with the same read-only canvas document used by the editor. */
export function CreativeVersionContent(props: Omit<ComponentProps<typeof CreativeVersionBody>, "Document">) {
  return <CreativeVersionBody {...props} Document={StaticDoc} />;
}

"use client";

import { MoreHelp } from "@/components/more-help";

/**
 * The step-by-step guide of each bundled connector kind (ADR 0274): what to set up in the source's own
 * system (an app registration, a service account, a key) before its settings can be filled in.
 * apps/web/src/help/load.test.ts checks that every "/help#…" here has its page.
 */
const GUIDES: Record<string, string> = {
  "academy.sharepoint": "/help#connector-sharepoint",
  "academy.fileshare": "/help#connector-file-server",
  "academy.confluence": "/help#connector-confluence",
  "academy.gdrive": "/help#connector-google-drive",
  "academy.s3": "/help#connector-s3",
};

/** The guide of a connector kind; another connector gets the general one. */
export function ConnectorGuide({ type, className }: { type: string; className?: string }) {
  const guide = GUIDES[type] ?? "/help#knowledge-connectors/another-connector";
  return <MoreHelp to={guide.slice("/help#".length)} className={className} />;
}

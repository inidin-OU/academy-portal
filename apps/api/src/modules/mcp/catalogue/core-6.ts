/** The core tools, part 6 of 7, in the catalogue's order. */
import { z } from "zod";
import { RegisterLtiPlatformRequest } from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, empty } from "./core-fields.js";

export const coreTools6: ToolSpec[] = [
  {
    name: "list_encryption_keys",
    title: "List encryption keys",
    description: "The organisation's data encryption keys (versions, provider, status).",
    method: "GET",
    path: "/v1/admin/keys",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "rotate_encryption_key",
    title: "Rotate the encryption key",
    description: "Create a new data key version; new data is encrypted with it.",
    method: "POST",
    path: "/v1/admin/keys/rotate",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "reencrypt_data",
    title: "Re-encrypt data",
    description: "Re-encrypt existing data with the current key version.",
    method: "POST",
    path: "/v1/admin/keys/reencrypt",
    permission: "manageOrg",
    input: empty,
  },

  // ── Learning platforms (LTI) ────────────────────────────────────────────
  {
    name: "lti_tool_configuration",
    title: "LTI tool configuration",
    description: "The URLs and keys an LMS (Moodle, Canvas, …) needs to add Academy as an LTI 1.3 tool.",
    method: "GET",
    path: "/v1/admin/lti/tool",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "list_lti_platforms",
    title: "List connected LMSs",
    description: "Learning platforms connected through LTI 1.3.",
    method: "GET",
    path: "/v1/admin/lti/platforms",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "add_lti_platform",
    title: "Connect an LMS",
    description: "Register an LMS (issuer, client id, deployment id, its auth/token/JWKS URLs).",
    method: "POST",
    path: "/v1/admin/lti/platforms",
    permission: "manageOrg",
    input: RegisterLtiPlatformRequest,
  },
  {
    name: "remove_lti_platform",
    title: "Disconnect an LMS",
    description: "Remove a connected learning platform.",
    method: "DELETE",
    path: "/v1/admin/lti/platforms/{platformId}",
    permission: "manageOrg",
    input: z.object({ platformId: id("platform") }),
  },
];

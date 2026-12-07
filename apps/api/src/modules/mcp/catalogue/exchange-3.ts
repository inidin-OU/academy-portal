/** The exchange tools, part 3 of 3, in the catalogue's order. */
import { z } from "zod";
import { CreateCannedReplyRequest } from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, confirm } from "./exchange-fields.js";

export const exchangeTools3: ToolSpec[] = [
  {
    name: "create_ticket_reply",
    title: "Add a prepared ticket answer",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/ticket-replies",
    input: CreateCannedReplyRequest,
    description: "Add a prepared answer with a title to a queue I handle.",
  },
  {
    name: "delete_ticket_reply",
    title: "Delete a prepared ticket answer",
    permission: "manageOrg",
    method: "DELETE",
    path: "/v1/ticket-replies/{id}",
    input: z.object({ id: id("Prepared answer"), queue: z.enum(["organisation"]), confirm }),
    query: ["queue"],
    dangerous: true,
    description: "Delete a prepared answer of a queue I handle.",
  },
];

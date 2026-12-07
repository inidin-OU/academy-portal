import { z } from "zod";

export const CreativeScope = z.enum(["platform", "organisation"]);
export type CreativeScope = z.infer<typeof CreativeScope>;
export const CreativeSpaceKind = z.enum(["personal", "individual", "class", "group"]);
export type CreativeSpaceKind = z.infer<typeof CreativeSpaceKind>;
export const CreativeMemberRole = z.enum(["owner", "trainer", "student", "viewer", "logistics", "budget"]);
export type CreativeMemberRole = z.infer<typeof CreativeMemberRole>;
/** How a project's work is seen: by the whole class, by its author and the trainers, or by the author's group. */
export const CreativeWorkMode = z.enum(["open", "closed", "groups"]);
export type CreativeWorkMode = z.infer<typeof CreativeWorkMode>;
export const CreateCreativeSpace = z.object({
  scope: CreativeScope,
  kind: CreativeSpaceKind.default("personal"),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).default(""),
});
/** A class's room (ADR 0084): its members are the class's. */
export const CreateClassRoom = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).default(""),
  defaultWorkMode: CreativeWorkMode.default("closed"),
});
export const UpdateCreativeSpace = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).optional(),
  status: z.enum(["active", "archived"]).optional(),
  defaultWorkMode: CreativeWorkMode.optional(),
  /** Learners may use the canvas assistant in this room (ADR 0122); trainers decide. */
  assistant: z.boolean().optional(),
});
export const InviteCreativeMember = z.object({
  email: z.email().trim().toLowerCase(),
  role: CreativeMemberRole.exclude(["owner"]).default("student"),
});
export const UpdateCreativeMember = z.object({
  role: CreativeMemberRole.exclude(["owner"]),
  active: z.boolean().optional(),
});
export interface CreativeAccess {
  scope: CreativeScope;
  enabled: boolean;
  canManage: boolean;
  canTeach: boolean;
  canParticipate: boolean;
  scopes: CreativeScope[];
}
export interface CreativeSpace {
  id: string;
  scope: CreativeScope;
  tenantId: string | null;
  kind: CreativeSpaceKind;
  title: string;
  description: string;
  status: "active" | "archived";
  /** The class the room belongs to (one room per class). */
  classId: string | null;
  className: string | null;
  defaultWorkMode: CreativeWorkMode;
  /** Learners may use the canvas assistant here (ADR 0122). */
  assistant: boolean;
  myRole: CreativeMemberRole;
  membershipStatus: "invited" | "active";
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface CreativeMember {
  id: string;
  name: string;
  role: CreativeMemberRole;
  status: "invited" | "active" | "revoked";
  me: boolean;
  source: "manual" | "class";
}

import type { Role } from "./api";

/**
 * What a person may do in an organisation. Roles grant permissions; the API, the MCP server and
 * the web app all ask for a permission, never for a role, so roles can change in one place. The
 * database mirrors this table in `roles_can()` (migrations/0209_org_roles.sql).
 */
export const permissions = [
  "learn",
  "teach",
  "mentor",
  "manageOrg",
  "manageKeys",
  "manageFinance",
  "manageHr",
  "grantRoles",
] as const;
export type Permission = (typeof permissions)[number];

/**
 * Each role opens its own area: administrators run the organisation but don't teach unless they
 * are trainers too (migrations/0113_roles_apart.sql). Finances belong to accounting, the
 * development of people to HR; only the global administrator holds everything and hands out
 * those roles (migrations/0209_org_roles.sql, ADR 0135).
 */
export const granted: Record<Role, readonly Permission[]> = {
  global_admin: ["learn", "manageOrg", "manageKeys", "manageFinance", "manageHr", "grantRoles"],
  org_admin: ["learn", "manageOrg", "manageKeys"],
  accounting: ["learn", "manageFinance"],
  hr: ["learn", "manageHr"],
  trainer: ["learn", "teach"],
  mentor: ["learn", "mentor"],
  mentee: ["learn"],
  student: ["learn"],
};

/** Permissions of the administrative roles: paused while a required second step is missing. */
export const dutyPermissions: readonly Permission[] = [
  "manageOrg",
  "manageKeys",
  "manageFinance",
  "manageHr",
  "grantRoles",
];

/** Roles that carry administrative duties; their holders count as administrators for two-step sign-in. */
export const dutyRoles: readonly Role[] = ["global_admin", "org_admin", "accounting", "hr"];

/** Roles only a global administrator hands out or takes away. */
export const privilegedRoles: readonly Role[] = ["global_admin", "accounting", "hr"];

/** Administrators of the organisation (global or not): they get the mail meant for its administration. */
export const adminRoles: readonly Role[] = ["global_admin", "org_admin"];

export type RoleHolder = { roles?: readonly Role[] };

/** A person's roles, from a session's user, token claims or a person row. */
export const rolesOf = (who: RoleHolder | null | undefined): readonly Role[] => who?.roles ?? [];

/** Whether someone has a permission through any of their roles. Nobody signed in has none. */
export const can = (who: RoleHolder | null | undefined, permission: Permission): boolean =>
  rolesOf(who).some((r) => granted[r].includes(permission));

/** Staff of the organisation: those who teach or run it (they see people, insights and compliance). */
export const isStaff = (who: RoleHolder | null | undefined): boolean => can(who, "teach") || can(who, "manageOrg");

/**
 * Who sees the compliance of required trainings: trainers (the requirements of their own courses)
 * and HR (all of them). Administrators alone don't (ADR 0135). The API asks for the same.
 */
export const compliancePermissions = ["teach", "manageHr"] as const satisfies readonly Permission[];
export const seesCompliance = (who: RoleHolder | null | undefined): boolean =>
  compliancePermissions.some((p) => can(who, p));

/** Whether someone holds a role with administrative duties. */
export const hasDuty = (who: RoleHolder | null | undefined): boolean => rolesOf(who).some((r) => dutyRoles.includes(r));

/**
 * Whether `actor` may change someone's roles from `from` to `to`: giving or taking a privileged
 * role (global admin, accounting, HR), or touching anyone who holds one, needs a global administrator.
 */
export const mayChangeRoles = (
  actor: RoleHolder | null | undefined,
  from: readonly Role[],
  to: readonly Role[],
): boolean => can(actor, "grantRoles") || ![...from, ...to].some((r) => privilegedRoles.includes(r));

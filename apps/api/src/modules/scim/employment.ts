import { UpdateEmploymentRequest, type UpdateEmploymentRequest as Change } from "@academy/contracts";
import { z } from "zod";

export const ENTERPRISE_USER = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
const enterprise = ENTERPRISE_USER.toLowerCase();
const core = "urn:ietf:params:scim:schemas:core:2.0:user:";
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Case-insensitive attribute names; manager.value is a local SCIM resource id, never an email. */
export function applyEmploymentAttribute(change: Change, path: string, value: unknown): boolean {
  let p = path.toLowerCase();
  if (p.startsWith(core)) p = p.slice(core.length);
  if (p === enterprise) {
    if (value === null) {
      change.department = null;
      change.employeeNumber = null;
      change.managerId = null;
    } else
      for (const [key, v] of Object.entries(z.record(z.string(), z.unknown()).parse(value)))
        applyEmploymentAttribute(change, `${ENTERPRISE_USER}:${key}`, v);
    return true;
  }
  const fields: Record<string, keyof Change> = {
    title: "jobTitle",
    [`${enterprise}:department`]: "department",
    [`${enterprise}:employeenumber`]: "employeeNumber",
    [`${enterprise}:manager.value`]: "managerId",
  };
  if (p === `${enterprise}:manager`) {
    const manager = value === null ? {} : z.record(z.string(), z.unknown()).parse(value);
    const key = Object.keys(manager).find((k) => k.toLowerCase() === "value");
    change.managerId = value === null ? null : z.uuid().parse(key === undefined ? undefined : manager[key]);
    return true;
  }
  const field = fields[p];
  if (!field) return false;
  const parsed = UpdateEmploymentRequest.parse({ [field]: value });
  Object.assign(change, parsed);
  return true;
}

export function employmentFromScim(body: unknown, replace = false): Change {
  const change: Change = replace ? { jobTitle: null, department: null, employeeNumber: null, managerId: null } : {};
  for (const [key, value] of Object.entries(object(body))) applyEmploymentAttribute(change, key, value);
  return UpdateEmploymentRequest.parse(change);
}

export const enterpriseSchema = {
  id: ENTERPRISE_USER,
  name: "EnterpriseUser",
  description: "Organisation employment and reporting line",
  attributes: [
    ...["department", "employeeNumber"].map((name) => ({
      name,
      type: "string",
      multiValued: false,
      required: false,
      mutability: "readWrite",
      returned: "default",
    })),
    {
      name: "manager",
      type: "complex",
      multiValued: false,
      required: false,
      mutability: "readWrite",
      returned: "default",
      subAttributes: [
        {
          name: "value",
          type: "string",
          multiValued: false,
          required: true,
          mutability: "readWrite",
          returned: "default",
        },
        {
          name: "$ref",
          type: "reference",
          referenceTypes: ["User"],
          multiValued: false,
          required: false,
          mutability: "readOnly",
          returned: "default",
        },
      ],
    },
  ],
};

import type { HrConnectionView } from "@academy/contracts";

/** Brand names, not translated. */
export const HR_NAMES: Record<Exclude<HrConnectionView["kind"], "file" | "rest" | "connector">, string> = {
  personio: "Personio",
  frappe: "Frappe HRMS",
  orangehrm: "OrangeHRM",
  odoo: "Odoo",
  horilla: "Horilla",
  factorial: "Factorial",
  hibob: "HiBob",
  workday: "Workday",
  successfactors: "SAP SuccessFactors",
};

/** Where each system documents its webhooks. */
export const HOOK_DOCS: Partial<Record<HrConnectionView["kind"], string>> = {
  personio: "https://developer.personio.de/reference/webhooks",
  frappe: "https://docs.frappe.io/framework/user/en/guides/integration/webhooks",
  factorial: "https://apidoc.factorialhr.com/docs/manage-webhooks",
  hibob: "https://apidocs.hibob.com/reference/getting-started-webhooks",
};

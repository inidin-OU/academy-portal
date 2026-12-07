import { z } from "zod";
import type { MyTraining } from "./teams";

const optionalText = z.string().trim().max(200).nullable();
export const EmploymentFields = z.object({
  jobTitle: optionalText,
  department: optionalText,
  location: optionalText,
  employeeNumber: z.string().trim().max(100).nullable(),
  entryDate: z.iso.date().nullable(),
  managerId: z.uuid().nullable(),
});
export const UpdateEmploymentRequest = EmploymentFields.partial().strict();
export type UpdateEmploymentRequest = z.infer<typeof UpdateEmploymentRequest>;
export type EmploymentSource = "manual" | "scim" | "entra" | "hr";
export type EmploymentField = keyof z.infer<typeof EmploymentFields>;
export type EmploymentFieldSources = Partial<Record<EmploymentField, { source: EmploymentSource; updatedAt: string }>>;
export interface EmploymentPerson extends z.infer<typeof EmploymentFields> {
  userId: string;
  name: string;
  email: string;
  source: EmploymentSource;
  fieldSources: EmploymentFieldSources;
  /** Current authority, independent of who last supplied a stored value. */
  managedBy: Partial<Record<EmploymentField, "hr">>;
  suspended: boolean;
}
export const ImportEmploymentRequest = z.object({
  dryRun: z.boolean().default(true),
  rows: z
    .array(
      UpdateEmploymentRequest.omit({ managerId: true }).extend({
        email: z.email(),
        managerEmail: z.union([z.email(), z.literal(""), z.null()]).optional(),
      }),
    )
    .min(1)
    .max(1000),
});
export type ImportEmploymentRequest = z.input<typeof ImportEmploymentRequest>;
export interface EmploymentImportResult {
  dryRun: boolean;
  applied: boolean;
  rows: { row: number; email: string; error: string | null }[];
}
export const TeamLeadsRequest = z
  .object({
    leads: z.array(z.object({ userId: z.uuid(), kind: z.enum(["lead", "deputy"]) })).max(50),
  })
  .refine((v) => new Set(v.leads.map((l) => l.userId)).size === v.leads.length, { message: "duplicate leader" });
export type TeamLeadsRequest = z.infer<typeof TeamLeadsRequest>;
export interface TeamLeadView {
  userId: string;
  name: string;
  kind: "lead" | "deputy";
}
export interface ManagedPerson {
  userId: string;
  name: string;
  email: string;
  jobTitle: string | null;
  department: string | null;
  location: string | null;
  /** The person's zone (ADR 0535 addendum Z6): their deadlines end at 24:00 there; the web shows them in it. */
  timeZone: string;
  trainings: MyTraining[];
}
export interface MyTeamOverview {
  enabled: boolean;
  people: ManagedPerson[];
}
export const ManagerReminderRequest = z.object({ requirementId: z.uuid() });

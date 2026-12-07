import { z } from "zod";

/** Certificate templates (ADR 0055): per organisation, or per course or programme, rendered to PDF on the server. */
export const certificatePlaceholders = [
  "name",
  "course",
  "organisation",
  "team",
  "completedOn",
  "validUntil",
  "score",
  "certificateId",
] as const;
export type CertificatePlaceholder = (typeof certificatePlaceholders)[number];

export const SaveCertificateTemplateRequest = z
  .object({
    /** Null: the organisation's default for all its courses. */
    courseId: z.uuid().nullable(),
    /** Empty: the standard heading in the person's language. */
    title: z.string().trim().max(120).default(""),
    /** Lines; "# " makes a line large, "## " medium. Empty: the standard wording in the person's language. */
    body: z.string().max(4000).default(""),
    signerName: z.string().trim().max(120).default(""),
    signerRole: z.string().trim().max(120).default(""),
    accent: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#4f46e5"),
    orientation: z.enum(["landscape", "portrait"]).default("landscape"),
  })
  .strict()
  .superRefine((v, ctx) => {
    for (const m of v.body.matchAll(/\{(\w+)\}/g)) {
      if (!(certificatePlaceholders as readonly string[]).includes(m[1]!))
        ctx.addIssue({ code: "custom", message: `unknown placeholder {${m[1]}}`, path: ["body"] });
    }
  });
export type SaveCertificateTemplateRequest = z.input<typeof SaveCertificateTemplateRequest>;
export type CertificateTemplateFields = z.output<typeof SaveCertificateTemplateRequest>;

export interface CertificateTemplateView extends CertificateTemplateFields {
  id: string;
  course: { id: string; title: string } | null;
  updatedAt: string;
}

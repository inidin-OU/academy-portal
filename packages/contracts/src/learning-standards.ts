import { z } from "zod";

const Https = z
  .url()
  .max(2000)
  .refine((v) => {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && !u.hash;
  }, "HTTPS URL required");
export const LtiPublicKeys = z
  .object({
    keys: z
      .array(
        z
          .object({
            kty: z.literal("RSA"),
            kid: z.string().min(1).max(100),
            n: z.string().min(300).max(1500),
            e: z.literal("AQAB"),
            alg: z.literal("RS256").optional(),
            use: z.literal("sig").optional(),
          })
          .strict(),
      )
      .min(1)
      .max(5),
  })
  .strict()
  .refine((v) => new Set(v.keys.map((k) => k.kid)).size === v.keys.length, "Duplicate key id");
export const RegisterLearningTool = z
  .object({
    name: z.string().trim().min(1).max(120),
    loginUrl: Https,
    redirectUris: z.array(Https).min(1).max(20),
    publicKeys: LtiPublicKeys,
  })
  .strict();
export type RegisterLearningTool = z.infer<typeof RegisterLearningTool>;
export const UpdateLearningTool = z
  .object({ enabled: z.boolean().optional(), publicKeys: LtiPublicKeys.optional() })
  .strict();
export type UpdateLearningTool = z.infer<typeof UpdateLearningTool>;
export interface LearningTool extends RegisterLearningTool {
  id: string;
  enabled: boolean;
}
export const AttachLearningTool = z
  .object({
    toolId: z.uuid(),
    targetUrl: Https,
    passThreshold: z.number().min(0).max(1).default(0.7),
    custom: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), z.string().max(1000)).default({}),
  })
  .strict()
  .refine((v) => Object.keys(v.custom).length <= 30);
export type AttachLearningTool = z.input<typeof AttachLearningTool>;
export interface LearningPlatformConfig {
  issuer: string;
  authorizationUrl: string;
  tokenUrl: string;
  jwksUrl: string;
}
export interface LearningLaunch {
  url: string;
  attemptId: string;
}
export interface LearningPackageView {
  id: string;
  kind: "cmi5" | "xapi" | "h5p";
  title: string;
  units: { id: string; title: string }[];
  /** Not every picture, sound or film inside could be read for Content Credentials (ADR 0320). */ aiCheckIncomplete?: true;
}
export interface LearningPackageLaunch {
  url: string;
  sessionId: string;
  registrationId: string;
  kind: "cmi5" | "xapi" | "h5p";
  units: { id: string; title: string }[];
  unitId: string;
  returnUrl: string;
}

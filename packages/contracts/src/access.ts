import { z } from "zod";
import { Locale, Password, slug, type AuthResponse, type Role } from "./api";
import type { OrganisationLegalLink } from "./organisation";

export const oauthProviders = ["google", "microsoft", "github"] as const;
export const OAuthProvider = z.enum(oauthProviders);
export type OAuthProvider = z.infer<typeof OAuthProvider>;

/** How people can sign in on this deployment. */
export interface AuthMethods {
  password: true;
  /** Set by the operator in the admin console (Settings). */
  magicLink: boolean;
  passkeys: boolean;
  /** Whether new organisations may sign up on their own. */
  signup: boolean;
  /** Whether students may create an account on the platform (without an organisation). */
  studentSignup: boolean;
  /** The closed beta (ADR 0401): signing up needs a beta code. */
  betaCode?: boolean;
  /** Organisations may offer their own company sign-in (found by email domain). */
  companySignIn: boolean;
  oauth: OAuthProvider[];
  /** Development only: sign in by email without proof. */
  devLogin: boolean;
  /** The public handbook's page on signing in, where the installation has a docs site (help audit H14). */
  signInHelp?: string | null;
}

export const LoginRequest = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
  /** Signs in this organisation's account (its own sign-in page); without it, whichever account the password opens. */
  tenantSlug: slug.optional(),
  /** Signs in the platform account, when the same email and password also open an organisation's account. */
  platform: z.boolean().optional(),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/**
 * The same email and password open several accounts (ADR 0023: a platform account and each
 * organisation's own): `409 choose_account` lists them, and the sign-in is repeated with the
 * chosen one's `tenantSlug`, or `platform` for the platform account.
 */
export interface AccountChoice {
  organisation: { slug: string; name: string } | null;
}

/** Sign-in or reset links: for this organisation's account only; without it, one for every account with the email. */
export const EmailRequest = z.object({ email: z.email(), locale: Locale.optional(), tenantSlug: slug.optional() });

/** A student or mentee creates an account on the platform; the password comes with the emailed link. */
/** A free learner's account; `adult`: they confirm being at least 18 (ADR 0216), else they are asked when they first use the AI. */
export const SignupAccountRequest = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email(),
  locale: Locale.optional(),
  adult: z.boolean().optional(),
  /** The closed beta (ADR 0401): the code from the platform team; ignored outside the beta. */
  betaCode: z.string().trim().max(40).optional(),
});
export type SignupAccountRequest = z.infer<typeof SignupAccountRequest>;
export type EmailRequest = z.infer<typeof EmailRequest>;

export const TokenRequest = z.object({ token: z.string().min(10).max(300) });

export const ResetPasswordRequest = z.object({ token: z.string().min(10).max(300), password: Password });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export interface InvitationInfo {
  email: string;
  name: string;
  organisation: string;
  invitedBy: string | null;
  methods: AuthMethods;
  /** The organisation's privacy notice (ADR 0250, 0312): its slug and the notice, null while it has none. */
  privacy: {
    slug: string;
    source: OrganisationLegalLink | null;
    /**
     * Its own text's sanitised HTML when it wrote the notice in the portal (ADR 0350): the invitation
     * shows it, since the person can't open a signed-in page yet; null otherwise.
     */
    html: string | null;
  };
}

export const AcceptInviteRequest = z.object({
  token: z.string().min(10).max(300),
  name: z.string().min(1).max(120).optional(),
  password: Password,
});
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequest>;

/** One of the person's organisations (the switcher in the menu). */
export interface MyOrganisation {
  slug: string;
  name: string;
  roles: Role[];
  /** The one this session is in. */
  current: boolean;
  /** Entered only through the organisation's company sign-in: where it starts. */
  companySignIn?: string;
}

/** Enters one of the person's organisations; without one, the person's own account (no organisation). */
export const SwitchOrganisationRequest = z.object({ tenantSlug: slug.optional() });

// ── Two-step sign-in and passkeys ──────────────────────────────────────────

/** Ways to confirm a sign-in after the password, email link or connected account. */
export type SecondFactor = "totp" | "passkey";

/** Returned instead of a session when the person has two-step sign-in switched on. */
export interface MfaChallenge {
  mfaRequired: true;
  /** Proves the first step; valid for 5 minutes. */
  ticket: string;
  methods: SecondFactor[];
}

export type SignInResult = AuthResponse | MfaChallenge;
export const isMfaChallenge = (r: SignInResult): r is MfaChallenge => "mfaRequired" in r;

/** A code from the authenticator app, or one of the recovery codes. */
const SecondFactorCode = z.string().trim().min(6).max(20);
export const MfaVerifyRequest = z.object({ ticket: z.string().min(10).max(200), code: SecondFactorCode });
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequest>;
export const SecondFactorCodeRequest = z.object({ code: SecondFactorCode });

/** Setting up an authenticator app: the secret to scan (as an otpauth:// link) or type in. */
export interface TotpSetup {
  secret: string;
  uri: string;
}

/** Shown once; each code signs in once when the authenticator app is not at hand. */
export interface RecoveryCodes {
  recoveryCodes: string[];
}

export interface PasskeyInfo {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** WebAuthn options for the browser (`PublicKeyCredential*OptionsJSON`), with the id to answer them under. */
export interface PasskeyOptions {
  challengeId: string;
  options: Record<string, unknown>;
}

/** The browser's answer (`RegistrationResponseJSON` / `AuthenticationResponseJSON`), checked on the server. */
const WebAuthnResponse = z.record(z.string(), z.unknown());

/**
 * People with two-step sign-in confirm adding a passkey with a current code, or with the `grant` from
 * their sign-in a moment ago (ADR 0225). `device`: a passkey on this device itself, not on a phone or
 * security key nearby.
 */
export const PasskeyRegistrationOptionsRequest = z.object({
  code: SecondFactorCode.optional(),
  grant: z.string().min(20).max(100).optional(),
  device: z.boolean().optional(),
});
/** The email is optional: it only routes the request to the region that holds the account. */
/**
 * `ticket`: the second step's, so the options are for the person's passkeys; `related`: the browser
 * supports WebAuthn related origins (ADR 0501: passkeys made before a move to another domain).
 */
export const PasskeySignInOptionsRequest = z.object({
  email: z.email().optional(),
  ticket: z.string().max(100).optional(),
  related: z.boolean().optional(),
});
export const PasskeySignInRequest = z.object({ challengeId: z.string().min(10).max(200), response: WebAuthnResponse });
export const AddPasskeyRequest = z.object({
  challengeId: z.string().min(10).max(200),
  name: z.string().trim().min(1).max(60).optional(),
  response: WebAuthnResponse,
});
export type AddPasskeyRequest = z.infer<typeof AddPasskeyRequest>;
export const RenamePasskeyRequest = z.object({ name: z.string().trim().min(1).max(60) });

/** How well a learner already knows their subject, as they describe it on their profile. */
export const knowledgeLevels = ["beginner", "intermediate", "advanced", "expert"] as const;
export const KnowledgeLevel = z.enum(knowledgeLevels);
export type KnowledgeLevel = z.infer<typeof KnowledgeLevel>;

/** What a person tells the AI mentor about themselves (and their name, split for the profile page). */
export interface LearnerProfile {
  firstName: string;
  lastName: string;
  level: KnowledgeLevel | null;
  interests: string;
  background: string;
}

export const UpdateMeRequest = z.object({
  /** Full name in one field; prefer firstName and lastName. */
  name: z.string().trim().min(1).max(120).optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  locale: Locale.optional(),
  /** The time zone the person chooses (an IANA name such as Europe/Paris); null: automatic, the device's (ADR 0535). */
  timeZone: z.string().trim().min(1).max(64).nullable().optional(),
  level: KnowledgeLevel.nullable().optional(),
  interests: z.string().trim().max(500).optional(),
  background: z.string().trim().max(1000).optional(),
});
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;

/** Admins rename their organisation; the slug in links stays the same. */
export const UpdateOrganisationRequest = z.object({ name: z.string().trim().min(1).max(120) });
export type UpdateOrganisationRequest = z.infer<typeof UpdateOrganisationRequest>;

export const ChangePasswordRequest = z.object({ current: z.string().max(200).optional(), password: Password });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

export interface ConnectedAccount {
  provider: OAuthProvider;
  email: string | null;
  createdAt: string;
}

/** A person's time zones (ADR 0535): what they chose, what their device reported, their organisation's, and the one that counts. */
export interface PersonTimeZones {
  /** Chosen in the profile; null: automatic. */
  chosen: string | null;
  /** Last reported by the device (the header X-Time-Zone). */
  detected: string | null;
  /** The zone of the organisation this session is in; null outside one. */
  organisation: string | null;
  /** The zone the person's times and own deadlines count in: chosen, else the device's, else the organisation's, else the platform's. */
  effective: string;
}

export interface AccountInfo {
  identityManagement?: import("./hr.js").IdentityManagement;
  /**
   * Through which app or agent this request came (ADR 0348): its name, whether it is the
   * platform's own learning app, and what the person allowed it. Absent in the portal's own session
   * and for personal access tokens.
   */
  connection?: { clientId: string; name: string; firstParty: boolean; scopes: import("./mcp.js").OAuthScope[] };
  /**
   * The rules that hold for me as a learner (ADR 0216, 0348): my age group (null: not known yet, so the
   * strictest rules), whether I count as a minor, whether the AI is open to me, and whether each
   * sentence is checked before it is shown or spoken. The learning app picks its profile by it.
   */
  learner?: { ageGroup: import("./age.js").AgeGroup | null; minor: boolean; aiAllowed: boolean; contentCheck: boolean };
  /**
   * The API's public origin (PUBLIC_API_URL), e.g. "https://api.academy.example.com": after a move to new
   * host names (ADR 0501) the learning app takes its new address from this signed-in answer only.
   */
  apiBase?: string;
  user: AuthResponse["user"];
  /** The organisation this session is in; null in a session without one (the platform). */
  organisation: { slug: string; name: string } | null;
  hasPassword: boolean;
  /** Two-step sign-in with an authenticator app, and how many recovery codes are left. */
  twoFactor: { totp: boolean; recoveryCodesLeft: number };
  passkeys: PasskeyInfo[];
  connected: ConnectedAccount[];
  profile: LearnerProfile;
  publicProfile: PublicProfileSettings;
  /** Whether the person may delete their account themselves; company accounts are deleted by their organisation. */
  deletion: { allowed: boolean; reason?: "company_account" | "no_account" };
  /** Whether the person may change their sign-in address themselves (ADR 0304), and a change waiting for its confirmation. */
  emailChange: EmailChangeInfo;
  /** The person's time zones (ADR 0535). */
  timeZone: PersonTimeZones;
}

/**
 * Changing one's own email address (ADR 0304): platform accounts only. "organisation_managed": an
 * organisation's own account, which its administrators (or its company sign-in, directory or HR
 * system) change; "company_sign_in": the person learns at an organisation that signs people with
 * this address in through its company sign-in only; "no_account": an LMS-created person.
 */
export interface EmailChangeInfo {
  allowed: boolean;
  /** Why not; null when it is allowed (the field stays, for the stable MCP contract). */
  reason?: "organisation_managed" | "company_sign_in" | "no_account" | null;
  /** The address waiting for its confirmation, and until when its link works. */
  pending: { email: string; expiresAt: string } | null;
}

/**
 * Asks to change one's own email address (ADR 0304), confirmed again: the password (and the
 * authenticator code where two-step sign-in is on), or a passkey of the account; without either, a
 * sign-in in the last ten minutes. The new address gets a link; only once it is confirmed does it count.
 */
export const ChangeEmailRequest = z.object({
  email: z.email().max(254),
  password: z.string().max(500).optional(),
  code: z.string().max(40).optional(),
  passkey: z.object({ challengeId: z.string().min(10).max(200), response: WebAuthnResponse }).optional(),
  locale: Locale.optional(),
});
export type ChangeEmailRequest = z.infer<typeof ChangeEmailRequest>;

/** An administrator who must set up a second step: until when their rights work without it (null: nothing required). */
/** After a move to another domain (ADR 0501): whether to ask the person to add a new passkey or an authenticator app. */
export interface PasskeyMoveNotice {
  notice: boolean;
}

export interface TwoFactorRequirement {
  deadline: string | null;
  paused: boolean;
}

/** Deleting one's own account: typed confirmation, and the password and second step when the account has them. */
export const DeleteAccountRequest = z.object({
  confirm: z.literal("delete"),
  password: z.string().max(500).optional(),
  code: z.string().max(40).optional(),
});
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequest>;

/** What a person shows outside the organisation: their photo, and (trainers) a listing on the public pages. */
export interface PublicProfileSettings {
  /** Profile photo (relative to the API), or null. */
  avatarUrl: string | null;
  /** The photo may appear on public pages; otherwise only signed-in members of the organisation see it. */
  avatarPublic: boolean;
  /** Whether this person may be listed publicly (trainers, administrators and owners). */
  canList: boolean;
  listed: boolean;
  headline: string;
  bio: string;
}

export const UpdatePublicProfileRequest = z.object({
  avatarPublic: z.boolean().optional(),
  listed: z.boolean().optional(),
  /** Both are consents (ADR 0293): the version of the text the person was shown, to give one, and its language. */
  avatarPublicVersion: z.string().max(40).optional(),
  listedVersion: z.string().max(40).optional(),
  locale: z.string().max(10).optional(),
  headline: z.string().trim().max(160).optional(),
  bio: z.string().trim().max(4000).optional(),
});
export type UpdatePublicProfileRequest = z.infer<typeof UpdatePublicProfileRequest>;

/** People list for admins: includes whether the person has signed in yet. */
export interface PersonView {
  identityManagement?: import("./hr.js").IdentityManagement;
  /** Signed up through the public catalog: a customer, not a member of the organisation. */
  external: boolean;
  id: string;
  email: string;
  name: string;
  roles: AuthResponse["user"]["roles"];
  status: "invited" | "active" | "suspended" | "erased";
  lastSignInAt: string | null;
  /** Profile photo (relative to the API), or null. */
  avatarUrl: string | null;
  firstName: string;
  lastName: string;
  /** Where the person comes from: created here, or by the organisation's company sign-in or directory. */
  source: PersonSource;
  /** The company sign-in's name (Manage → Sign-in), for the sources other than local and scim. */
  sourceName: string | null;
  hasPassword: boolean;
  /** An administrator set a start password; the person chooses their own at the next sign-in. */
  passwordChangeRequired: boolean;
  /** Age group and status (ADR 0216): the one that counts, and whether what the person said differs from what was set here. */
  ageGroup: import("./age.js").AgeGroup | null;
  engagement: import("./age.js").EngagementKind | null;
  ageConflict: boolean;
  /** Administrators only: the person restricted processing or objected to profiling (ADR 0293); only they change it. */
  rights?: import("./person-rights.js").PersonRightsState;
}

/**
 * Local people are managed here; the others by their company (Microsoft Entra ID, Google
 * Workspace, another OpenID Connect provider, or a directory over SCIM), so name, email and
 * password are read-only here.
 */
export const personSources = ["local", "microsoft", "google", "oidc", "saml", "scim"] as const;
export type PersonSource = (typeof personSources)[number];

/** Admins change a local person's name and email (Manage → People). */
export const UpdatePersonRequest = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60),
  email: z.email().optional(),
});
export type UpdatePersonRequest = z.infer<typeof UpdatePersonRequest>;

/** Admins set a start password for a local person; it only lets them choose their own. */
export const SetPersonPasswordRequest = z.object({ password: Password });
export type SetPersonPasswordRequest = z.infer<typeof SetPersonPasswordRequest>;

/** Welcome wizard: what the person chose to do first, and whether they have been through it. */
export const onboardingGoals = [
  "start-course",
  "ask-ai",
  "live",
  "mentoring",
  "groups",
  "create-course",
  "record",
  "presentation",
  "class",
  "invite",
  "organisation",
  "sell",
  "integrations",
] as const;
export const OnboardingGoal = z.enum(onboardingGoals);
export type OnboardingGoal = z.infer<typeof OnboardingGoal>;

export interface OnboardingState {
  done: boolean;
  goal: OnboardingGoal | null;
}

/** done: finished or skipped; false shows the wizard again (from the help page). */
export const UpdateOnboardingRequest = z.object({ done: z.boolean(), goal: OnboardingGoal.nullable().optional() });
export type UpdateOnboardingRequest = z.infer<typeof UpdateOnboardingRequest>;

/**
 * The notice not to enter sensitive information (ADR 0349), confirmed once per person: their
 * account, or the membership of someone an LMS created. Null until they confirm it.
 */
export interface SensitiveNoticeState {
  confirmedAt: string | null;
}

/**
 * Portal-wide sign-in and signup settings, kept in `platform_settings` and set by the operator in the
 * admin console; the portal only reads them.
 */
export const PlatformSettings = z.object({
  /** New organisations may sign up on their own (otherwise the operator creates them in the admin console). */
  signupOrganisations: z.boolean(),
  /** Students and mentees may create an account on the platform, without an organisation. */
  signupStudents: z.boolean(),
  magicLink: z.boolean(),
  passkeys: z.boolean(),
  /** Which configured providers are offered. */
  oauth: z.object({ google: z.boolean(), microsoft: z.boolean(), github: z.boolean() }),
  /** Organisation administrators must use two-step sign-in. */
  twoFactorForAdmins: z.boolean(),
  /** Organisations may connect their own sign-in (Microsoft Entra, Google Workspace, OpenID Connect). */
  orgSignIn: z.boolean(),
  /** Organisations may switch placement and learning evidence on for people under 18 (ADR 0217); off locks it for all. */
  minorAssessment: z.boolean(),
  /**
   * The closed beta (ADR 0401): students and organisations may sign up, whatever the two switches
   * above say, but only with an unused beta code from the operator.
   */
  betaMode: z.boolean(),
});
export type PlatformSettings = z.infer<typeof PlatformSettings>;

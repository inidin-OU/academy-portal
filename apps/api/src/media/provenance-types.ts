/**
 * The constants and types of the AI marks and Content Credentials: what the platform makes with AI, what a file
 * carries, the log line, the settings, and the shapes the signing parts hand each other. No state and no logic.
 */
import type { Config } from "../config.js";
import type { OkmsSettings, TransitSettings } from "./key-source.js";

/** The IPTC digital source type of content a trained model made. */
export const TRAINED_ALGORITHMIC_MEDIA = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";

/**
 * The version of the product as a generator of Content Credentials (ADR 0366): what the conformance
 * application, each manifest and the entry in C2PA's list of conforming products have in common.
 * Raise it with every change to what is signed or how (the kinds of file, the manifest's parts, the
 * key's place, the version of the specification), and tell C2PA before such a change goes live
 * (docs/content-credentials-runbook.md). Fixes that change none of that keep it; the commit after
 * the "+" tells builds apart.
 */
export const CONTENT_CREDENTIALS_PRODUCT_VERSION = "1.0.0";

/** The version of the C2PA specification the manifests here follow (the conformance programme asks for it in each). */
export const C2PA_SPEC_VERSION = "2.4";

/**
 * What the platform makes with AI, with the fixed title its file carries. Only these go into a
 * signed manifest: never a prompt, a name or anything else a person typed (C2PA guidance 5.1.1.1).
 */
export const AI_MEDIA_KINDS = {
  cover: "Course cover",
  slide: "Slide picture",
  avatarVideo: "AI avatar video",
  lessonAudio: "Lesson audio",
  narration: "Course narration",
  readAloud: "Read aloud",
  /** A file a person uploaded and called AI-made, or that came with credentials saying so (ADR 0317). */
  upload: "Uploaded file",
  /** A file the portal made from another one: a conversion, another size (ADR 0317). */
  derived: "Derived file",
  /** A made-up file of the signer's self-test (ADR 0367). */
  selfTest: "Self-test file",
} as const;
/** One of the kinds the platform makes with AI. */
export type AiMediaKind = keyof typeof AI_MEDIA_KINDS;

/** What made a file and which kind it is. */
export interface AiMediaInfo {
  /** The model or service that made it, e.g. "FLUX.2 [pro]", "OpenAI GPT Image", "HeyGen"; see `generatorName`. */
  generator: string;
  kind: AiMediaKind;
}

/**
 * Whose Content Credentials the file carries:
 * - `ours`: signed here as made by a trained model;
 * - `provider`: the provider's own: valid, from a signer on the C2PA trust list, and saying a trained model made it;
 * - `provider-unrecognised`: the provider's own and intact, but its signer isn't on the trust list, or the manifest doesn't say AI;
 * - `provider-invalid`: a manifest that doesn't validate (the file changed after signing, or the manifest is damaged);
 * - `unchecked`: the file may carry a manifest, and the C2PA library isn't here to read it;
 * - `none`: no Content Credentials.
 */
export const CREDENTIALS = [
  "ours",
  "provider",
  "provider-unrecognised",
  "provider-invalid",
  "unchecked",
  "none",
] as const;
/** One of the answers to whose Content Credentials a file carries. */
export type Credentials = (typeof CREDENTIALS)[number];

/** A file in memory after the marking: its bytes, its marks and what it came with. */
export interface Marked {
  data: Buffer;
  /** `xmp`: the IPTC label was put into the file here. `c2pa`: valid, trusted Content Credentials that say AI (`ours` or `provider`). */
  marks: { xmp: boolean; c2pa: boolean };
  credentials: Credentials;
  /** What the file came with, as it was read before anything was done to it; null where it could not be read. */
  came?: CredentialsSeen | null;
}

/** One file as it went through the marking, for the log (ADR 0310). No person, no organisation, no file name. */
export interface ContentCredentialsLine {
  kind: AiMediaKind;
  generator: string;
  mediaType: string | null;
  bytes: number;
  came: CredentialsSeen | null;
  /** `refused`: in production, the file was not made. */
  outcome: Credentials | "refused";
  reason: string | null;
  mode: "production" | "test" | "off";
  keySource: "file" | "transit" | "okms";
}

/** The C2PA library's module. */
export type C2pa = typeof import("@contentauth/c2pa-node");
/** The settings for Content Credentials; the trust anchors may be left out (the C2PA trust list then). */
export interface ContentCredentialsConfig {
  contentCredentials: Omit<
    Config["contentCredentials"],
    "trustAnchors" | "transit" | "okms" | "mode" | "tsaHeaders" | "compress" | "ingestSigned"
  > & {
    /** Gone with ADR 0364 (no key in the database); still taken as null from older callers. */
    stored?: null;
    trustAnchors?: string | null;
    transit?: TransitSettings | null;
    okms?: OkmsSettings | null;
    mode?: "production" | "test" | "off";
    /** Headers the time-stamp authority asks for (an API key), ADR 0362. */
    tsaHeaders?: [string, string][];
    /** Compressed manifests where the format allows them (ADR 0362); off only when said so. */
    compress?: boolean;
    /**
     * Files that come with Content Credentials are taken in as the parent of a manifest of the
     * portal's own, their manifests kept inside, instead of being passed on as they came (ADR 0385).
     * Off unless switched on in the admin console.
     */
    ingestSigned?: boolean;
  };
}

/** A manifest builder of the library. */
export type Builder = ReturnType<C2pa["Builder"]["withJson"]>;
/** A file in memory, or where it lies on disk (large files are never read whole, ADR 0320). */
export type Asset = { buffer: Buffer; mimeType: string } | { path: string; mimeType: string };
/** Where the library writes a signed file: a buffer it fills, or a path. */
export type Output = { buffer: Buffer | null } | { path: string };
/** The library with a way to sign what a builder holds: with a key of this process, or through a KMS. */
export interface Signing {
  lib: C2pa;
  compress: boolean;
  /** The trust settings an ingredient's manifest is checked against while it is taken in (ADR 0417). */
  trust: TrustSettings;
  sign(builder: Builder, input: Asset, output: Output): Promise<void>;
}

/** The library's trust settings: claim signers and time-stamp authorities each against their own list. */
export type TrustSettings = {
  trust_config: string;
  anchors: { trust_kind: "manifest" | "tsa"; trust_uri: string; trust_anchors: string }[];
};

/** What reading a file's Content Credentials found. */
export interface CredentialsSeen {
  /** `trusted`: valid and from a signer under a trust anchor. `unrecognised`: valid, the signer under none. `invalid`: doesn't validate. */
  state: "none" | "trusted" | "unrecognised" | "invalid";
  /** Some manifest in the file says a trained model made the content. */
  ai: boolean;
  /** Who signed the active manifest, as its certificate names them. */
  signer: string | null;
  /** The active manifest's signature carries a time-stamp. */
  timeStamped?: boolean;
}

/** What a manifest of the portal says: its title, what happened, and where it came from. */
export interface ManifestParts {
  title: string;
  /** The actions, the first one `c2pa.created` or `c2pa.opened`. */
  actions: object[];
  /** Statements the portal was told and doesn't vouch for (gathered assertions). */
  gathered?: { label: string; data: object }[];
  /** The file this one was opened from: its bytes, with its own manifest where it has one; and its media type where it isn't this file's. */
  parent?: Buffer | { path: string };
  parentType?: string;
  /** The parent carries no manifest and is known to be AI-made: its ingredient says so (C2PA 2.4 §18.16.11). */
  parentAi?: boolean;
  /** Further files placed into this one (`componentOf`, each with a `c2pa.placed` action by its label). */
  components?: { label: string; asset: { path: string }; type: string; ai: boolean }[];
}

/** A file on disk after the marking: where it was signed to, and what it came with. */
export interface FileMarked {
  /** Where the signed file was written (the `out` asked for); null: the file stays as it is. */
  signed: string | null;
  credentials: Credentials;
  came: CredentialsSeen | null;
  /** The file counts as AI-made. */
  ai: boolean;
}

/** An upload after the marking, with whether it counts as AI-made. */
export interface UploadMarked extends Marked {
  /** The file counts as AI-made: its uploader said so, or it came with Content Credentials that say so. */
  ai: boolean;
}

/** What the portal did to make one file from another, as C2PA names it; none of these changes what the content shows. */
export type DerivedAction = "c2pa.transcoded" | "c2pa.converted" | "c2pa.resized.proportional" | "c2pa.repackaged";

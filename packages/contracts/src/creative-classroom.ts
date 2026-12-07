import { z } from "zod";
import { currencies } from "./classes";
import { MaterialLink, MaterialPicture } from "./material-catalog";
import type { CreativeArtifact } from "./creative-artifacts";

// ── Groups in a project ───────────────────────────────────────────────────

/** The trainer's groups for a project in "groups" mode: each member in at most one. */
export const SetCreativeGroups = z.object({
  groups: z.array(z.object({ name: z.string().trim().min(1).max(120), memberIds: z.array(z.uuid()).max(200) })).max(50),
});
export interface CreativeGroup {
  id: string;
  name: string;
  members: { memberId: string; name: string | null }[];
}

// ── Canvases ──────────────────────────────────────────────────────────────

/**
 * A board a trainer sets up in a room (ADR 0103): personal (everyone gets their own copy), for the
 * whole class, or a presentation board that everyone reads and the chosen people (or all) add to.
 */
export const CreativeBoardKind = z.enum(["person", "class", "presentation"]);
export type CreativeBoardKind = z.infer<typeof CreativeBoardKind>;
export const CreateCreativeBoard = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: CreativeBoardKind,
    everyoneAdds: z.boolean().default(false),
    writerIds: z.array(z.uuid()).max(500).default([]),
  })
  .strict();
export const UpdateCreativeBoard = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    everyoneAdds: z.boolean().optional(),
    writerIds: z.array(z.uuid()).max(500).optional(),
    archived: z.boolean().optional(),
  })
  .strict();
export interface CreativeBoardInfo {
  id: string;
  title: string;
  kind: CreativeBoardKind;
  everyoneAdds: boolean;
  /** Members chosen to add to a presentation board (shown to the trainers). */
  writerIds: string[];
}

/** The canvases of a room the person may open (ADR 0097, 0103). */
export interface CreativeCanvases {
  /** One's own sketchbook in this room. */
  mine: CreativeArtifact | null;
  classCanvas: CreativeArtifact | null;
  groups: { groupName: string | null; projectTitle: string | null; canvas: CreativeArtifact }[];
  /** Other people's sketchbooks one may see. */
  people: { name: string | null; canvas: CreativeArtifact }[];
  /** The trainer's boards: one's own copy of a personal board, the shared canvas of the others, and other people's copies one may see. */
  boards: {
    board: CreativeBoardInfo;
    mine: CreativeArtifact | null;
    canvas: CreativeArtifact | null;
    people: { name: string | null; canvas: CreativeArtifact }[];
  }[];
}

/** A canvas of one's own across all class rooms (ADR 0099): one's own, the class's, one's groups', the trainer's boards. */
export interface CreativeCanvasEntry {
  id: string;
  spaceId: string;
  spaceTitle: string;
  role: "person" | "group" | "class";
  groupName: string | null;
  projectTitle: string | null;
  boardTitle: string | null;
  boardKind: CreativeBoardKind | null;
  updatedAt: string;
}

/** Copies files of other canvases of the room into this one (ADR 0103): old id → new id. */
export const CopyCreativeAssets = z.object({ assetIds: z.array(z.uuid()).min(1).max(20) }).strict();

// ── Dates in the room ─────────────────────────────────────────────────────

export const CreativeDateKind = z.enum(["consultation", "walkthrough", "deadline", "other"]);
export type CreativeDateKind = z.infer<typeof CreativeDateKind>;
export const CreativeDateInput = z.object({
  kind: CreativeDateKind,
  title: z.string().trim().min(1).max(200),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).nullable().default(null),
  link: z
    .url()
    .max(2000)
    .refine((s) => /^https?:\/\//.test(s), "http or https")
    .nullable()
    .default(null),
  note: z.string().trim().max(2000).default(""),
  projectId: z.uuid().nullable().default(null),
});
export interface CreativeDate {
  id: string;
  kind: CreativeDateKind;
  title: string;
  startsAt: string;
  endsAt: string | null;
  link: string | null;
  note: string;
  projectId: string | null;
}

// ── Material kits ─────────────────────────────────────────────────────────

/** One line of the bill of materials, per person; where to buy it and a picture of it are optional (ADR 0199). */
export const KitItem = z.object({
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive().max(100_000),
  unit: z.string().trim().max(40).default(""),
  /** Optional, smallest currency unit. */
  unitPriceCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
  note: z.string().trim().max(500).default(""),
  link: MaterialLink,
  picture: MaterialPicture,
});
export type KitItem = z.infer<typeof KitItem>;

/** A package the trainer sends to each participant, or a list participants get themselves (ADR 0199). */
export const kitDeliveries = ["package", "self"] as const;
export type KitDelivery = (typeof kitDeliveries)[number];

export const KitInput = z.object({
  title: z.string().trim().min(1).max(200),
  delivery: z.enum(kitDeliveries).default("package"),
  items: z.array(KitItem).min(1).max(200),
  instructions: z.string().trim().max(20000).default(""),
  shippingCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
  currency: z.enum(currencies).default("eur"),
});
export type KitInput = z.infer<typeof KitInput>;

/** Cost of one kit for one person: items with a price, plus shipping. null when nothing has a price. */
export function kitTotalCents(kit: Pick<KitInput, "items" | "shippingCents">): number | null {
  const priced = kit.items.filter((i) => i.unitPriceCents !== null);
  if (!priced.length && kit.shippingCents === null) return null;
  return Math.round(priced.reduce((sum, i) => sum + i.quantity * i.unitPriceCents!, 0)) + (kit.shippingCents ?? 0);
}

export interface KitVersion {
  id: string;
  kitId: string;
  number: number;
  title: string;
  delivery: KitDelivery;
  items: KitItem[];
  instructions: string;
  shippingCents: number | null;
  currency: string;
  totalCents: number | null;
  createdAt: string;
}
export interface Kit {
  id: string;
  title: string;
  archived: boolean;
  current: KitVersion;
  /** Courses that name this kit (any of its versions), for planning. */
  courses: { id: string; title: string }[];
  updatedAt: string;
}

// ── A project's kit: packing list and each participant's package ──────────

export const KitPackageStatus = z.enum(["open", "sent", "received", "problem"]);
export type KitPackageStatus = z.infer<typeof KitPackageStatus>;
export const UpdateKitPackage = z.object({
  status: KitPackageStatus,
  problem: z.string().trim().max(2000).default(""),
});
export interface KitPackage {
  memberId: string;
  name: string | null;
  status: KitPackageStatus;
  problem: string;
  me: boolean;
  /** Whether the person has an address in their profile (trainers only). */
  hasAddress: boolean | null;
}
export interface ProjectKit {
  kit: KitVersion;
  /** Everything for the whole class: quantity per person × participants. */
  packing: { name: string; unit: string; quantity: number }[];
  packages: KitPackage[];
  /** Planned cost for all participants, when the kit has prices. */
  totalCents: number | null;
}

// ── Kits planned under teaching, used in courses and room projects (ADR 0191) ──

/** Packages of one place by state; people without a package yet count as open. */
export interface KitPackageCounts {
  open: number;
  sent: number;
  received: number;
  problem: number;
}
/** A course a kit can be attached to, with the kit it names now. */
export interface KitPlaceCourse {
  id: string;
  title: string;
  status: string;
  kitId: string | null;
  kitVersionId: string | null;
  number: number | null;
  participants: number;
  packages: KitPackageCounts;
}
/** A project in a room I teach, with the kit it uses now. */
export interface KitPlaceProject {
  spaceId: string;
  spaceTitle: string;
  projectId: string;
  projectTitle: string;
  kitId: string | null;
  kitVersionId: string | null;
  number: number | null;
  participants: number;
  packages: KitPackageCounts;
}
export interface KitPlaces {
  courses: KitPlaceCourse[];
  projects: KitPlaceProject[];
}
/** Where to attach a kit: a course, or a project of a room (both ids). */
export const KitPlace = z.object({
  courseId: z.uuid().optional(),
  spaceId: z.uuid().optional(),
  projectId: z.uuid().optional(),
});
export type KitPlace = z.infer<typeof KitPlace>;

/** One participant's package in a course. */
export interface CourseKitPackage {
  userId: string;
  name: string | null;
  status: KitPackageStatus;
  problem: string;
  me: boolean;
  /** Whether the person has an address in their profile (trainers only). */
  hasAddress: boolean | null;
}
/** A course's kit: trainers see packing list, packages and cost; a learner the kit without prices and their own package. */
export interface CourseKit {
  kit: KitVersion;
  manages: boolean;
  /** Whether the shipping list with the postal addresses opens: the course's own trainers and administrators (ADR 0313). */
  addresses: boolean;
  packing: { name: string; unit: string; quantity: number }[];
  packages: CourseKitPackage[];
  totalCents: number | null;
}

// ── Work log of analogue work ─────────────────────────────────────────────

export const ProtocolEntry = z.object({
  id: z.uuid(),
  at: z.iso.datetime({ offset: true }),
  text: z.string().max(5000),
  /** Photos: files of the same draft. */
  assetIds: z.array(z.uuid()).max(20),
  /** Kit lines used (their index in the kit). */
  materials: z.array(z.number().int().min(0).max(199)).max(200),
});
export type ProtocolEntry = z.infer<typeof ProtocolEntry>;
export const CreativeProtocolContent = z.object({ entries: z.array(ProtocolEntry).max(500) }).strict();
export type CreativeProtocolContent = z.infer<typeof CreativeProtocolContent>;

// ── Postal address in the profile ─────────────────────────────────────────

export const PostalAddress = z.object({
  name: z.string().trim().min(1).max(200),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).default(""),
  postalCode: z.string().trim().min(1).max(20),
  city: z.string().trim().min(1).max(120),
  country: z.string().trim().length(2).toUpperCase(),
});
export type PostalAddress = z.infer<typeof PostalAddress>;

/** A course's material: what a kit costs per participant, for the trainer's planning. */
export interface CourseMaterial {
  kitVersionId: string;
  title: string;
  totalCents: number | null;
  currency: string;
}

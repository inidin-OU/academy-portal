/** The account page's parts, and which of them a person sees. */
import type { AccountInfo } from "@academy/contracts";
import type { useAuth } from "@/lib/auth";

/** Every part of the account page; the ids stay, links and help point at them. */
export const TABS = [
  "profile",
  "notifications",
  "voice",
  "security",
  "devices",
  "assistants",
  "data",
  "contracts",
] as const;
/** One part of the account page. */
export type AccountTab = (typeof TABS)[number];

/** The parts this person sees, in order, and the one shown: the picked one if it is among them, else the first. */
export function visibleTabs(
  organisation: AccountInfo["organisation"],
  kind: NonNullable<ReturnType<typeof useAuth>["session"]>["kind"],
  tab: AccountTab,
): { tabs: readonly AccountTab[]; shown: AccountTab } {
  // On the platform (no organisation) only the sign-in settings, the account itself and the learner profile
  // for the AI companion (a profile tab with that one row) belong to the person.
  // Their voice too: the platform's reads to them (Meine Stimme sits in the profile in an organisation).
  // Those who learn on their own hold their contracts (Premium) themselves; an organisation's are under Finances
  // (ADR 0229).
  const ownContracts = kind === "account" || kind === "learner";
  const tabs: readonly AccountTab[] = [
    ...(organisation
      ? (["profile", "notifications", "voice", "security", "devices", "assistants", "data"] as const)
      : (["profile", "security", "voice", "devices", "assistants", "data"] as const)),
    ...(ownContracts ? (["contracts"] as const) : []),
  ];
  const shown = (tabs as readonly string[]).includes(tab) ? tab : tabs[0]!;
  return { tabs, shown };
}

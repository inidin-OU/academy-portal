"use client";

import { useEffect, useState } from "react";
import { can } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { usePrivacyNotice } from "@/lib/privacy-notices";

/*
 * Who the session's organisation serves (ADR 0485): an internal one has no public page, no prices
 * and no sales, so the portal does not offer them. The API refuses them too; this only keeps the
 * choices out of sight. Unknown (loading, a platform session) counts as not internal.
 */
export function useInternalAudience(): boolean {
  return usePrivacyNotice()?.organisation?.audience === "internal";
}

const pastSales = new Map<string, Promise<boolean>>();

/**
 * Whether an internal organisation sold something while it still had outside participants (ADR 0485,
 * the owner's decision of 01.12.2026): only then Admin → Sales stays, as "Earlier sales", so refunds
 * and invoices of those orders are still reached; without any it is gone. Asked once per session, and
 * only for someone who sees the sales; false while not known.
 */
export function usePastSales(): boolean {
  const { session } = useAuth();
  const internal = useInternalAudience();
  const token = session?.token ?? null;
  const asks = internal && token !== null && can(session?.user, "manageFinance");
  const [had, setHad] = useState(false);
  useEffect(() => {
    if (!asks || !token) return;
    let asked = pastSales.get(token);
    if (!asked) {
      asked = api.orders(token).then(
        (r) => r.orders.length > 0,
        () => false,
      );
      pastSales.set(token, asked);
    }
    let live = true;
    void asked.then((v) => live && setHad(v));
    return () => {
      live = false;
    };
  }, [asks, token]);
  return asks && had;
}

/** Whether someone sets prices: finances, in an organisation with outside participants (ADR 0485). */
export function useMayPrice(): boolean {
  const { session } = useAuth();
  const internal = useInternalAudience();
  return can(session?.user, "manageFinance") && !internal;
}

/** Who a course is for, the public catalog only for an organisation with outside participants. */
export function courseAudienceOptions<A extends string>(
  locked: boolean,
  admin: boolean,
  internal: boolean,
  [people, organisation, everyone]: readonly [A, A, A],
): { value: A; disabled: boolean }[] {
  return [
    { value: people, disabled: locked },
    { value: organisation, disabled: locked },
    ...(internal ? [] : [{ value: everyone, disabled: !admin }]),
  ];
}

/**
 * Who a live session can be for: an internal organisation has no public catalog, so "public" is not
 * offered (the API refuses it too, ADR 0485). A session that is public already keeps its value shown.
 */
export function liveVisibilityOptions<V extends string>(internal: boolean, all: readonly V[], current: V): V[] {
  return all.filter((v) => !internal || v !== "public" || v === current);
}

/** The parts of the profile: an internal organisation has no legal texts to publish (ADR 0485). */
export const profileParts = <P extends string>(parts: readonly P[], audience: "internal" | "external") =>
  parts.filter((p) => p !== "legal" || audience === "external");

"use client";

/** The menu's own state in the portal's frame: folded or not, the column that is open, what the person may see. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AuthResponse } from "@academy/contracts";
import { api } from "@/lib/api";
import type { SectionKey } from "@/lib/nav/routes";

/**
 * Whether the menu on the left is folded to its slim column of icons (desktop; it never goes away
 * entirely). Folded is the start, so the page gets the room; unfolding holds for this sign-in: a reload
 * keeps it, the next sign-in starts folded again.
 */
export function useNavCollapsed(signIn: string): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(true);
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("academy.nav") ?? "null") as { s: string; c: boolean } | null;
      setCollapsed(stored?.s === signIn ? stored.c : true);
    } catch {
      setCollapsed(true);
    }
  }, [signIn]);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("academy.nav", JSON.stringify({ s: signIn, c: !c }));
      } catch {}
      return !c;
    });
  return [collapsed, toggle];
}

/** The rail's columns: the main point picked, the one floating beside the folded rail, and the name under the pointer. */
export function useNavPanels(pathname: string) {
  // The main point picked in the rail; when none is, the one of the page that is open.
  const [picked, setPicked] = useState<SectionKey | null>(null);
  // Folded: the main point whose pages float beside the rail (on hover, focus or a click).
  const [flyout, setFlyout] = useState<SectionKey | null>(null);
  // With a column already open, passing over other rail entries on the way to it must not swap it: a
  // switch by hovering waits a moment. Leaving the entry before cancels it.
  const flyoutNow = useRef<SectionKey | null>(null);
  // Up to date before the next event, as the column on screen.
  useLayoutEffect(() => {
    flyoutNow.current = flyout;
  });
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverOff = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  const hoverTo = (key: SectionKey | null) => {
    hoverOff();
    if (flyoutNow.current === null || flyoutNow.current === key) return setFlyout(key);
    hoverTimer.current = setTimeout(() => setFlyout(key), 250);
  };
  // Folded single column: the name of the icon under the pointer (fixed, so the scrolling column doesn't cut it off).
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const showTip = (el: HTMLElement, label: string) => {
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2 });
  };
  // A new page closes the columns.
  const [page, setPage] = useState(pathname);
  if (page !== pathname) {
    setPage(pathname);
    setPicked(null);
    setFlyout(null);
    setTip(null);
  }
  return { picked, setPicked, flyout, setFlyout, hoverOff, hoverTo, tip, setTip, showTip };
}

export type NavPanels = ReturnType<typeof useNavPanels>;

/** The scopes whose Creative Space a session can reach. */
const creativeScopes = (kind: AuthResponse["kind"]) =>
  kind === "account"
    ? ["platform" as const]
    : kind === "learner"
      ? ["platform" as const, "organisation" as const]
      : ["organisation" as const];

/** Whether Creative Space has a place in the person's menu (unknown, so hidden, until the API says). */
export function useCreativeNav(session: AuthResponse | null | undefined, pathname: string) {
  const [creativeNav, setCreativeNav] = useState<{ token: string; visible: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    setCreativeNav(null);
    if (session) {
      const token = session.token;
      void Promise.all(
        creativeScopes(session.kind).map((scope) =>
          api
            .creative(token)
            .access(scope)
            .catch(() => null),
        ),
      ).then((results) => {
        if (active)
          setCreativeNav({
            token,
            visible: results.some((a) => a && (a.canManage || (a.enabled && a.canParticipate))),
          });
      });
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the session's token and kind are read, and both are listed; a new session object with the same ones needs no new check
  }, [session?.token, session?.kind, pathname]);
  return creativeNav?.token === session?.token && !!creativeNav?.visible;
}

/** Whether the organisation runs line management, so its team leads get their team in the menu. */
export function useManagementNav(session: AuthResponse | null | undefined, pathname: string) {
  const [management, setManagement] = useState<{ token: string; enabled: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    const token = session?.token;
    // Asked again on every page; until the answer is in, the team stays hidden.
    // oxlint-disable-next-line react/set-state-in-effect -- hidden from the new page on until its answer is in, not shown from an earlier one
    setManagement(null);
    if (token && session.kind !== "account" && session.kind !== "learner") {
      void api.management.enabled(token).then(
        (r) => {
          if (active) setManagement({ token, enabled: r.enabled });
        },
        () => {},
      );
    }
    return () => {
      active = false;
    };
  }, [session?.token, session?.kind, pathname]);
  return management?.token === session?.token && !!management?.enabled;
}

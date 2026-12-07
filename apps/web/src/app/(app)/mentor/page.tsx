"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCompanion, type CompanionMode } from "@/components/companion-overlay";
import { useAuth } from "@/lib/auth";

const MODES: CompanionMode[] = ["courses", "plan", "knowledge", "me"];

/**
 * The learning companion has no page of its own any more: it opens over every page from the button
 * at the bottom right. Old links (/mentor, /mentor?mode=plan) open it over the start page.
 */
export default function MentorPage() {
  const router = useRouter();
  const { show } = useCompanion();
  const { session } = useAuth();
  // Free learners start on My learning (also without an organisation, ADR 0340).
  const start = session?.kind === "account" || session?.kind === "learner" ? "/learning" : "/home";
  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get("mode") as CompanionMode | null;
    show(mode && MODES.includes(mode) ? mode : "courses");
    router.replace(start);
  }, [show, router, start]);
  return null;
}

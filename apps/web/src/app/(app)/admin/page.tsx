"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { adminTarget } from "@/lib/admin-parts";

/**
 * The administration starts with its people; the old addresses (/admin#signin, /admin#integrations/chat/slack,
 * /admin?tab=integrations&slack=ok) land on their part and topic, with their query flags.
 */
export default function AdminStart() {
  const router = useRouter();
  useEffect(() => {
    router.replace(adminTarget(window.location.search, window.location.hash));
  }, [router]);
  return null;
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** A page that moved: old links and bookmarks land on its new address, with the tab they named. */
export function MovedTo({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`${href}${window.location.search}${window.location.hash}`);
  }, [href, router]);
  return null;
}

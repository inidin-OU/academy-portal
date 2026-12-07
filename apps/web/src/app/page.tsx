"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";

/** The portal has no public front page (ADR 0282): signed in to home, else to the sign-in. */
export default function Index() {
  const { session, ready } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (ready) router.replace(session ? "/home" : "/login");
  }, [ready, session, router]);
  return null;
}

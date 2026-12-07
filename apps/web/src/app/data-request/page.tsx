"use client";

import { RequireSession } from "@/components/require-session";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** A data request is made signed in, under My account → Data (ADR 0282); there is no public form. */
export default function DataRequestPage() {
  return (
    <RequireSession>
      <ToAccount />
    </RequireSession>
  );
}

function ToAccount() {
  const router = useRouter();
  useEffect(() => router.replace("/account#data"), [router]);
  return null;
}

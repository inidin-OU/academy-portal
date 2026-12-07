"use client";

import { useSearchParams } from "next/navigation";
import { InboxView } from "@/components/inbox";

export default function InboxPage() {
  const search = useSearchParams();
  // ?c= a conversation in the organisation; ?p= one with the platform's team.
  return (
    <InboxView
      key={`${search.get("c") ?? ""}:${search.get("p") ?? ""}`}
      initialId={search.get("c")}
      initialPlatformId={search.get("p")}
    />
  );
}

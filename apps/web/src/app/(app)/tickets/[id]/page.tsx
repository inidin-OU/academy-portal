"use client";

import { useParams } from "next/navigation";
import { MovedTo } from "@/components/moved";

/** Moved under the administration; links in older mails still open the ticket. */
export default function Moved() {
  const { id } = useParams<{ id: string }>();
  return <MovedTo href={`/admin/tickets/${id}`} />;
}

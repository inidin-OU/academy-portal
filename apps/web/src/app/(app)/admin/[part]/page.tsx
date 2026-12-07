"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { AdminPage, adminHref, adminPartOf } from "@/components/admin-page";

/** A part of the administration: /admin/people, /admin/sign-in and so on. */
export default function AdminPartPage() {
  const { part: slug } = useParams<{ part: string }>();
  const router = useRouter();
  const part = adminPartOf(slug);
  // An unknown part, or a key in place of its address (/admin/signin): the right page.
  useEffect(() => {
    if (!part) router.replace("/admin");
    else if (adminHref(part) !== `/admin/${slug}`) router.replace(adminHref(part));
  }, [part, slug, router]);
  return part ? <AdminPage part={part} /> : null;
}

"use client";

import { useCallback } from "react";
import { useParams } from "next/navigation";
import { CatalogPage } from "@/components/catalog";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";

/** An organisation's course catalogue, for signed-in people (ADR 0337). */
export function OrganisationCatalogPage() {
  const { slug } = useParams<{ slug: string }>();
  const token = useAuth().session?.token ?? "";
  const load = useCallback(() => api.publicCatalog(token, decodeURIComponent(slug)), [slug, token]);
  return <CatalogPage load={load} homeHref={`/o/${slug}`} />;
}

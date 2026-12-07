"use client";

import { useEffect, useState } from "react";
import type { LegalDocumentsView, SourceCodeView } from "@academy/contracts";
import { api } from "@/lib/api";

/** The published legal documents, loaded once per page view (footer and pages share it). */
let loading: Promise<LegalDocumentsView> | null = null;
export function useLegalDocuments(): LegalDocumentsView["documents"] | null {
  const [docs, setDocs] = useState<LegalDocumentsView["documents"] | null>(null);
  useEffect(() => {
    loading ??= api.legal().catch(() => {
      loading = null;
      return { documents: {} };
    });
    let live = true;
    void loading.then((v) => {
      if (live) setDocs(v.documents);
    });
    return () => {
      live = false;
    };
  }, []);
  return docs;
}

/** The licence and where the running version's source is (AGPLv3 section 13), loaded once per page view. */
let loadingSource: Promise<SourceCodeView | null> | null = null;
export function useSourceCode(): SourceCodeView | null {
  const [source, setSource] = useState<SourceCodeView | null>(null);
  useEffect(() => {
    loadingSource ??= api.sourceCode().catch(() => {
      loadingSource = null;
      return null;
    });
    let live = true;
    void loadingSource.then((v) => {
      if (live) setSource(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return source;
}

/**
 * Where the right of withdrawal is to read (ADR 0283): its own page while published, else the terms
 * of use, which then contain it; null when neither is published.
 */
export function withdrawalHref(docs: LegalDocumentsView["documents"] | null): string | null {
  return docs?.withdrawal ? "/legal/withdrawal" : docs?.terms ? "/legal/terms" : null;
}

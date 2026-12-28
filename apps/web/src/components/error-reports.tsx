"use client";

/**
 * The portal's pages report their uncaught errors to the API (central logging, ADR 0669): the window's errors and
 * rejected promises here, the error pages' through `reportPageError`. A signed-in session's handle goes along so the
 * API can note the organisation; without one the report goes all the same (the sign-in page can fail too).
 */
import { useEffect, useRef } from "react";
import { useParams, usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { API_URL } from "@/lib/api-base";
import {
  configureErrorReports,
  installErrorReports,
  pagePattern,
  reportClientError,
  reportRequest,
  type PageParams,
  type ReportSender,
} from "@/lib/client-errors";

/** Posts a report to the API's `/v1/client-errors`, with the session's handle when there is one. */
export function portalErrorSender(token: string | null): ReportSender {
  return (report) =>
    fetch(`${API_URL}/v1/client-errors`, {
      ...reportRequest(report, token ? { authorization: `Bearer ${token}` } : {}),
      credentials: "include",
    });
}

/** Reports an error an error page caught, for the page it happened on; without a sender yet, anonymously. */
export function reportPageError(error: unknown, pathname: string, params: PageParams = {}, signedIn = true): void {
  if (!signedIn) configureErrorReports(portalErrorSender(null));
  reportClientError(error, pagePattern(pathname, params));
}

/** Mounted once in the root layout: sets the sender for the current session and listens for uncaught errors. */
export function ErrorReports() {
  const { session } = useAuth();
  const pathname = usePathname();
  const params = useParams() ?? {};
  const pattern = pagePattern(pathname ?? "/", params);
  // The listener below reads the current page's pattern; kept up to date after each render.
  const page = useRef(pattern);
  useEffect(() => {
    page.current = pattern;
  }, [pattern]);
  const token = session?.token ?? null;

  useEffect(() => {
    configureErrorReports(portalErrorSender(token));
  }, [token]);
  useEffect(() => installErrorReports(() => page.current), []);
  return null;
}

"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { MascotProvider } from "./provider";
import { MascotStill } from "./still";

/**
 * An error page with the mascot saying oops (ADR 0368) and a plain way back. Signed in, the
 * operator's set (or the organisation's neutral choice); signed out, the neutral figure, because
 * the set is for signed-in people only.
 */
export function MascotErrorPage({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  const { session } = useAuth();
  const { t } = useI18n();
  return (
    <main className="hero-glow flex min-h-dvh items-center justify-center px-4 py-10" data-testid="error-page">
      <div className="w-full max-w-md space-y-4 text-center">
        <div className="flex justify-center">
          <MascotProvider>
            <MascotStill slot="pose.oops" size={120} />
          </MascotProvider>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600">{title}</h1>
        <p className="text-slate-600 dark:text-slate-300">{text}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {children}
          <Link
            href={session ? "/home" : "/login"}
            className="inline-flex rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t("mascot.notFound.back")}
          </Link>
        </div>
      </div>
    </main>
  );
}

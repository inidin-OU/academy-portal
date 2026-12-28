// The portal's root layout: metadata, the providers every page needs, and the pages' error reports (ADR 0669).
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/lib/auth";
import { I18nProvider } from "@/lib/i18n";
import { LocaleSync } from "@/components/locale-sync";
import { DeviceStorageTidy } from "@/components/device-storage-tidy";
import { DialogHost } from "@/components/dialogs";
import { ErrorReports } from "@/components/error-reports";
import { RecorderProvider } from "@/components/studio/recorder-bar";
import { getPortalContext } from "@/lib/portal-server";
import { PortalProvider } from "@/lib/portal";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const portal = await getPortalContext();
  return {
    title: portal.branding?.enabled ? portal.branding.title : portal.operator.product,
    ...(portal.branding?.enabled && portal.branding.logoUrl
      ? { icons: { icon: portal.apiUrl + portal.branding.logoUrl } }
      : {}),
    description: portal.branding?.enabled
      ? portal.branding.welcome
      : (portal.operator.description ?? "Live, on-demand, self-paced and AI-mentored learning in one place."),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
  colorScheme: "light",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const portal = await getPortalContext();
  return (
    <html lang="en">
      <head>
        {/* Holds even while the full policy is only reported (src/proxy.ts, ACADEMY_CSP=report-only). */}
        <meta httpEquiv="Content-Security-Policy" content="object-src 'none'; base-uri 'self'" />
        <meta name="academy-api" content={portal.apiUrl} />
      </head>
      <body>
        <I18nProvider>
          <AuthProvider>
            <PortalProvider context={portal}>
              <ErrorReports />
              <LocaleSync />
              <DeviceStorageTidy />
              <DialogHost />
              <RecorderProvider>{children}</RecorderProvider>
            </PortalProvider>
          </AuthProvider>
        </I18nProvider>
      </body>
    </html>
  );
}

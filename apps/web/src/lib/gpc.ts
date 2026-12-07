"use client";

import { useSyncExternalStore } from "react";

/**
 * Global Privacy Control (https://globalprivacycontrol.org): the browser's signal that the person
 * objects to any sale or sharing of their data. The portal sells nothing and tracks nothing, so the
 * signal changes no behaviour; it is honoured everywhere (public/.well-known/gpc.json), shown on the
 * data request page, and the API records it with data requests (Sec-GPC header).
 */
export function globalPrivacyControl(): boolean {
  return (
    typeof navigator !== "undefined" &&
    (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
  );
}

const noChange = () => () => {};
/** Whether this browser sends Global Privacy Control; false on the server. */
export function useGlobalPrivacyControl(): boolean {
  return useSyncExternalStore(noChange, globalPrivacyControl, () => false);
}

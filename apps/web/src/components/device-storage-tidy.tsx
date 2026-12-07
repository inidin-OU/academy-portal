"use client";

import { useEffect } from "react";
import { migrateDeviceStorage } from "@/lib/device-storage";

/** Once per page load: choices kept on this device without a date, or past it, are removed (ADR 0314). */
export function DeviceStorageTidy() {
  useEffect(() => migrateDeviceStorage(), []);
  return null;
}

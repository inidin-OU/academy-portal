import { refitAll } from "../adaptive/fitting.js";
import type { JobContext } from "./context.js";

/** The knowledge-tracing parameters fitted again every `config.bktFitHours` hours, when that is above 0. */
export function startBktFit({ services, log, config }: JobContext) {
  // Periodic re-fit of knowledge-tracing parameters (cheap: a few EM runs per tenant).
  const fitTimer =
    config.bktFitHours > 0
      ? setInterval(
          () => void refitAll(services.sql).catch((err) => log.error({ err }, "BKT re-fit failed")),
          config.bktFitHours * 3600_000,
        )
      : undefined;
  fitTimer?.unref();
  return fitTimer;
}

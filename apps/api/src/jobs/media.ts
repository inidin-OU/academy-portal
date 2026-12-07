import { sweepMediaProxyRefs } from "../media/proxy.js";
import { MediaPipeline, repairStreamsWithoutInit } from "../media/pipeline.js";
import type { JobContext } from "./context.js";

/** Providers' preview addresses, every six hours. */
export function startMediaProxySweep({ services, log }: JobContext) {
  // Providers' preview addresses (ADR 0336): those not asked for in 90 days go.
  const sweepMediaProxy = () =>
    void sweepMediaProxyRefs(services.sql).catch((err) => log.error({ err }, "media proxy sweep failed"));
  const mediaProxyTimer = setInterval(sweepMediaProxy, 6 * 3600_000);
  mediaProxyTimer.unref();
  return mediaProxyTimer;
}

/** The media pipeline's workers, and the repair of streams without their init segment once. */
export function startMediaPipeline({ services, log, config }: JobContext) {
  const media = new MediaPipeline({
    sql: services.sql,
    store: services.store,
    transcriber: services.transcriber,
    speech: services.speech,
    log,
    config,
  });
  media.start(config.mediaWorkers);
  void repairStreamsWithoutInit(services.sql, services.store, log).catch((err: unknown) =>
    log.error({ err }, "stream repair failed"),
  );
  return media;
}

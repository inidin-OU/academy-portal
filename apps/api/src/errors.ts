import type { FastifyError, FastifyInstance } from "fastify";
import { ZodError, type z } from "zod";
import { KeyDestroyedError, KeyUnavailableError } from "./crypto/kms-errors.js";
import { ContentCredentialsUnavailable } from "./media/content-credentials-error.js";

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    /** Data the caller needs to act on the error (e.g. the people a course can't be assigned to). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what = "resource") => new HttpError(404, "not_found", `${what} not found`);
export const forbidden = () => new HttpError(403, "forbidden", "insufficient permissions");

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  return schema.parse(body ?? {});
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError | HttpError | ZodError | Error, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ ...err.extra, error: err.code, message: err.message });
    }
    // In production no AI media leave without Content Credentials (ADR 0303): the reason goes to the log, not to the person.
    if (err instanceof ContentCredentialsUnavailable) {
      req.log.error({ reason: err.reason }, "AI media refused: Content Credentials can not be signed");
      return reply.status(err.statusCode).send({ error: err.code, message: err.message });
    }
    // A voucher's limit, checked again where its use is recorded (migration 0452): what the check before missed in a race.
    if ((err as { code?: string }).code === "AC005") {
      const used = (err as Error).message === "voucher_redeemed";
      return reply
        .status(409)
        .send(
          used
            ? { error: "voucher_redeemed", message: "you have already redeemed this voucher" }
            : { error: "voucher_used_up", message: "this voucher has been used up" },
        );
    }
    if ((err as { code?: string }).code === "AC003")
      return reply
        .status(409)
        .send({ error: "field_owned_by_hr", message: "These identity fields are managed by HR." });
    // Encrypted data whose key is gone for good, or whose (tenant-held) key service refuses or is down.
    if (err instanceof KeyDestroyedError)
      return reply.status(410).send({ error: "key_destroyed", message: err.message });
    if (err instanceof KeyUnavailableError)
      return reply.status(503).send({ error: "key_unavailable", message: err.message });
    if (err instanceof ZodError) {
      const message = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      return reply.status(400).send({ error: "validation_failed", message });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, "request failed");
    return reply.status(status).send({
      error: status >= 500 ? "internal" : ((err as FastifyError).code ?? "error"),
      message: status >= 500 ? "internal error" : err.message,
    });
  });
}

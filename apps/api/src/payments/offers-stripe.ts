import { formEncode, StripeError, type StripeConfig } from "./stripe.js";

// Pin the response schema independently of the merchant's webhook/API default version.
export async function offerStripe(
  cfg: StripeConfig,
  method: "GET" | "POST" | "DELETE",
  path: string,
  params: Record<string, unknown> = {},
  key?: string,
): Promise<Record<string, any>> {
  const form = formEncode(params);
  const res = await fetch(
    `${cfg.apiUrl}/v1/${path}${(method === "GET" || method === "DELETE") && form.size ? "?" + form : ""}`,
    {
      method,
      headers: {
        authorization: `Bearer ${cfg.secretKey}`,
        "Stripe-Version": "2024-06-20",
        "content-type": "application/x-www-form-urlencoded",
        ...(key ? { "idempotency-key": key } : {}),
      },
      ...(method === "GET" || method === "DELETE" ? {} : { body: form }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  const body = (await res.json()) as Record<string, any>;
  // Stripe's own reason goes into the log (callers answer people without it).
  // A list (a Checkout's line items) has no id of its own.
  if (!res.ok || (!body.id && body.object !== "list"))
    throw new StripeError(
      res.status,
      `Stripe ${method} ${path.split("/")[0]} failed: ${String(body.error?.code ?? body.error?.type ?? "no id")} ${String(body.error?.message ?? "").slice(0, 300)}`.trim(),
    );
  return body;
}
export function providerId(value: unknown): string | null {
  return typeof value === "string"
    ? value
    : value && typeof value === "object" && "id" in value && typeof value.id === "string"
      ? value.id
      : null;
}

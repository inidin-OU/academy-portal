import { describe, expect, it } from "vitest";
import { ReviewError, checkReviewUrl, probeReview, type ProbeIo } from "../src/knowledge/review-connection.js";

/** A server answering like vLLM, Ollama or llama.cpp would, at any address. */
function server(
  kind: "vllm" | "ollama" | "llamacpp" | "other",
  opts: { status?: number; models?: string[] } = {},
): ProbeIo {
  return {
    async json(url) {
      const path = new URL(url).pathname;
      if (path === "/v1/models")
        return {
          status: opts.status ?? 200,
          body: {
            data: (opts.models ?? ["qwen3.5-2b"]).map((id) => ({ id, owned_by: kind === "vllm" ? "vllm" : "library" })),
          },
        };
      if (path === "/api/version" && kind === "ollama") return { status: 200, body: { version: "0.9.0" } };
      if (path === "/props" && kind === "llamacpp") return { status: 200, body: { default_generation_settings: {} } };
      return { status: 404, body: null };
    },
    async tls() {
      return { address: "203.0.113.7", certSha256: "ab".repeat(32) };
    },
  };
}

const input = { url: "https://review.example.org/v1", apiKey: "secret-key-1", model: "qwen3.5-2b" };

describe("the review model's server (ADR 0482)", () => {
  it("must be https and no cloud vendor's API", () => {
    expect(() => checkReviewUrl("http://review.example.org")).toThrow(ReviewError);
    for (const url of [
      "https://api.openai.com/v1",
      "https://my-resource.openai.azure.com",
      "https://api.anthropic.com",
      "https://api.mistral.ai",
      "https://openrouter.ai/api",
      "https://bedrock-runtime.eu-central-1.amazonaws.com",
      "https://generativelanguage.googleapis.com",
    ])
      expect(() => checkReviewUrl(url), url).toThrow(/cloud vendor/);
    expect(() => checkReviewUrl("https://user:pass@review.example.org")).toThrow(ReviewError);
    expect(checkReviewUrl("https://review.example.org:8443/v1").hostname).toBe("review.example.org");
  });

  it("is recognised as vLLM, Ollama or llama.cpp, with its address and certificate", async () => {
    for (const kind of ["vllm", "ollama", "llamacpp"] as const)
      expect(await probeReview(input, server(kind))).toEqual({
        server: kind,
        address: "203.0.113.7",
        certSha256: "ab".repeat(32),
      });
  });

  it("is refused when it is another server, lacks the model or refuses the key", async () => {
    await expect(probeReview(input, server("other"))).rejects.toMatchObject({ code: "server_unknown" });
    await expect(probeReview(input, server("vllm", { models: ["llama-3"] }))).rejects.toMatchObject({
      code: "model_missing",
    });
    await expect(probeReview(input, server("vllm", { status: 401 }))).rejects.toMatchObject({ code: "unauthorised" });
  });
});

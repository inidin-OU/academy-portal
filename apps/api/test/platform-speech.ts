import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import type { TestContext } from "./helpers.js";

/**
 * The platform's speech recognition on a stand-in server, as the admin console stores it (the
 * portal has no speech server of its own in its settings: ASR_* became this). Switches the
 * platform's AI on; the function it returns takes it all away again (the next test files expect no
 * platform AI settings).
 */
export async function platformSpeech(
  ctx: TestContext,
  endpoint: string,
  model = "whisper-1",
): Promise<() => Promise<void>> {
  await inScope(ctx.services.sql, null, async (tx) => {
    const id = await insertConnection(
      tx,
      null,
      new AiKeys({ kms: ctx.services.kms }),
      { name: new URL(endpoint).host, vendor: "compatible", apiKey: null, keyHint: null, endpoint },
      null,
    );
    await setModel(tx, null, id, { role: "transcription", model });
    await saveRoutes(tx, null, { "transcription.media": [id] }, true);
    await saveScopeSettings(tx, null, { enabled: true }, null);
  });
  ctx.services.aiRouter.forget(null);
  return async () => {
    await ctx.services.sql`delete from platform.ai_connections`;
    await ctx.services.sql`delete from platform.ai_scope_settings`;
    ctx.services.aiRouter.forget(null);
  };
}

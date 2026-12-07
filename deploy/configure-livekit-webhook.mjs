// Configure the local media server after the API update. Never print credentials.
import { readFileSync, writeFileSync, renameSync, statSync, chmodSync, chownSync } from "node:fs";
const [configFile, envFile, apiUrl] = process.argv.slice(2);
if (!configFile || !envFile || !apiUrl) throw new Error("config, API environment and API URL required");
const config = readFileSync(configFile, "utf8");
const match = readFileSync(envFile, "utf8").match(/^LIVEKIT_API_KEY=(.*)$/m);
if (!match) throw new Error("LiveKit API key missing");
const key = match[1].trim().replace(/^(['"])(.*)\1$/, "$2");
const endpoint = new URL("/v1/livekit/webhook", apiUrl).href;
if (!key || !["http:", "https:"].includes(new URL(endpoint).protocol)) throw new Error("invalid webhook configuration");
const begin = "# BEGIN Academy attendance webhook";
const end = "# END Academy attendance webhook";
const block = `${begin}\nwebhook:\n  api_key: ${JSON.stringify(key)}\n  urls:\n    - ${JSON.stringify(endpoint)}\n${end}\n`;
let next;
if (config.includes(begin) && config.includes(end)) {
  const start = config.indexOf(begin),
    finish = config.indexOf(end) + end.length;
  next = config.slice(0, start) + block.trimEnd() + config.slice(finish);
} else if (/^webhook:/m.test(config)) {
  console.log("Existing custom LiveKit webhook configuration preserved; verify attendance endpoint manually.");
  process.exit(0);
} else {
  next = config.trimEnd() + "\n\n" + block;
}
if (next === config) {
  console.log("LiveKit attendance webhook configured");
  process.exit(0);
}
const stat = statSync(configFile);
writeFileSync(configFile + ".attendance-new", next, { mode: stat.mode & 0o777 });
chmodSync(configFile + ".attendance-new", stat.mode & 0o777);
chownSync(configFile + ".attendance-new", stat.uid, stat.gid);
renameSync(configFile + ".attendance-new", configFile);
console.log("LiveKit attendance webhook configured; restarting media server");
process.exit(10);

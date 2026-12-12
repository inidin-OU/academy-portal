// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { readFileSync } from "node:fs";
import { startGate } from "./gate.js";

/**
 * The Git gate's service (ADR 0265), run as root by academy-git-gate.service: it holds the docker
 * socket so the API doesn't have to. It reads no settings of the API, only its own environment:
 * GIT_GATE_SOCKET (the socket), GIT_GATE_USER (the API's user: git runs as it in the container, and
 * its group may connect), GIT_CONTAINER and GIT_DOCKER.
 */
const socket = process.env.GIT_GATE_SOCKET || "/run/academy-git/gate.sock";
const user = process.env.GIT_GATE_USER || "academy-api";
const container = process.env.GIT_CONTAINER || "academy-git";
if (!/^[\w.-]+$/.test(container)) throw new Error("GIT_CONTAINER: a container name");

const [, , uid, gid] =
  readFileSync("/etc/passwd", "utf8")
    .split("\n")
    .find((l) => l.split(":")[0] === user)
    ?.split(":") ?? [];
if (!uid || !gid || !Number(uid)) throw new Error(`no user ${user} other than root`);

await startGate({
  socket,
  docker: process.env.GIT_DOCKER || "docker",
  container,
  user: `${uid}:${gid}`,
  gid: Number(gid),
  log: console,
});
console.log(`academy-git-gate: git in ${container} as ${user} (${uid}:${gid}) at ${socket}`);

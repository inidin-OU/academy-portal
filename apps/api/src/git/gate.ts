/**
 * The Git gate (ADR 0265): the API runs without root, so it can't use docker. A small root service
 * holds the docker socket instead and does exactly one thing for it: `docker exec -i --user <the
 * API's uid:gid> <container> git <args>` in the fixed Git container, for the git calls the API makes
 * (an allow-list per subcommand, below) and an exact list of environment variables.
 *
 * Protocol over a unix socket, one call per connection: the client sends one JSON line
 * `{"args": [...], "env": {...}}`, then git's input as frames. A frame is one byte channel, four
 * bytes length and the bytes. The client's channels are 4 (input) and 5 (end of input); the gate's
 * are 1 (stdout), 2 (stderr) and 3 (exit, `{"code": n | null}`), after which it ends the
 * connection. A client that goes away kills the call.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { chmod, chown, rm } from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { PassThrough } from "node:stream";

const STDOUT = 1,
  STDERR = 2,
  EXIT = 3,
  INPUT = 4,
  INPUT_END = 5;
const MAX_HEADER = 256 * 1024;
const MAX_ARGS = 64;
const MAX_VALUE = 8192;
const MAX_ENV = 64;
const CALL_TIMEOUT_MS = 15 * 60_000;
const MAX_CALLS = 32;

/** The repositories and the platform's hooks inside the Git container (git/server.ts and server-core.ts). */
const REPOS = "/repos";
const HOOKS = "/academy/hooks";

/** One git call the API asks of the gate: its arguments and its environment. */
export interface GateCall {
  args: string[];
  env: Record<string, string>;
}

/*
 * What git may be asked: exactly the calls git/server*.ts make, nothing that runs another program.
 * No `-c` but two fixed settings, no --exec-path, --upload-pack, --config-env or URL transports;
 * repositories and files only under /repos; --receive-pack only as the platform's own hooked
 * receive-pack. The environment is an exact list, and git's configuration through it only the
 * http-backend settings the API sets.
 */
const inRepos = (p: string) =>
  (p === REPOS || p.startsWith(`${REPOS}/`)) &&
  !p
    .split("/")
    .slice(1)
    .some((s) => s === "" || s === "." || s === "..");
/** A revision, object or path argument: no option, no transport. */
const plain = (a: string) =>
  a.length > 0 && !a.startsWith("-") && !a.includes("::") && !a.includes("://") && !/[\r\n]/.test(a);
const REFSPEC =
  /^(\+?refs\/(heads|tags)\/\*:refs\/(heads|tags)\/\*|([0-9a-f]{40}|[0-9a-f]{64})?:refs\/heads\/[^\s:\\~^?*[\0-]+[^\s:\\~^?*[\0]*)$/;
const RECEIVE_PACK = new RegExp(
  `^--receive-pack=git -c 'core\\.hooksPath=${HOOKS}' -c receive\\.fsckObjects=true -c receive\\.maxInputSize=\\d{1,15} receive-pack$`,
);
const GLOBAL_CONFIG = new Set(["safe.directory=*", "core.quotePath=false"]);

interface Rule {
  /** Options as given, and options with a value after "=" by their prefix. */
  flags?: readonly string[];
  prefixes?: readonly string[];
  /** Positional arguments: each checked in order; the last check repeats for the rest. */
  positional?: readonly ((a: string) => boolean)[];
  min?: number;
  max?: number;
  /** "--" may come, followed by paths. */
  paths?: boolean;
  /** Options taking the next argument, with its check. */
  valued?: Readonly<Record<string, (a: string) => boolean>>;
}

const rev = plain;
const RULES: Readonly<Record<string, Rule>> = {
  init: { flags: ["-q", "--quiet", "--bare", "--initial-branch=main"], positional: [inRepos], min: 1, max: 1 },
  "for-each-ref": { prefixes: ["--count=", "--format="], positional: [(a) => /^refs\/[\w./*-]*$/.test(a)] },
  bundle: { flags: ["--quiet", "--all", "-"], positional: [(a) => a === "create"], min: 1, max: 1 },
  fetch: { flags: ["-q"], positional: [inRepos, (a) => REFSPEC.test(a)], min: 2 },
  push: {
    flags: ["--porcelain"],
    prefixes: ["--receive-pack="],
    positional: [inRepos, (a) => REFSPEC.test(a)],
    min: 2,
  },
  "symbolic-ref": { flags: ["-q"], positional: [(a) => a === "HEAD"], min: 1, max: 1 },
  "rev-parse": { flags: ["--verify", "--quiet"], positional: [rev], min: 1, max: 1 },
  "ls-tree": { flags: ["-l", "-z"], positional: [rev], min: 1, max: 1, paths: true },
  "cat-file": { flags: ["-t", "-s"], positional: [rev], min: 1, max: 2 },
  log: {
    flags: ["--topo-order", "--decorate=full", "--all"],
    prefixes: ["--format=", "--max-count=", "--skip="],
    positional: [rev],
    max: 1,
    paths: true,
  },
  show: { flags: ["-s"], prefixes: ["--format="], positional: [rev], min: 1, max: 1 },
  "diff-tree": {
    flags: ["-r", "-M", "--root", "--no-commit-id", "--numstat", "-z", "-p", "--no-color", "--no-ext-diff"],
    positional: [rev],
    min: 1,
    max: 2,
  },
  archive: { flags: ["--format=zip"], prefixes: ["--prefix="], positional: [rev], min: 1, max: 1 },
  "read-tree": { flags: ["--empty"], positional: [rev], max: 1 },
  "hash-object": { flags: ["-w", "--stdin"], max: 0 },
  "update-index": { flags: ["-z", "--index-info"], max: 0 },
  "write-tree": { max: 0 },
  "commit-tree": { valued: { "-p": rev, "-F": (a) => a === "-" }, positional: [rev], min: 1, max: 1 },
  "merge-base": { flags: ["--is-ancestor"], positional: [rev], min: 2, max: 2 },
  "merge-tree": { flags: ["--write-tree", "-z", "--no-messages"], positional: [rev], min: 2, max: 2 },
  "http-backend": { max: 0 },
};

/** Variables with a fixed value, and those whose value is checked. */
const ENV_FIXED: Readonly<Record<string, string>> = {
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  HOME: "/tmp",
  GIT_PROJECT_ROOT: REPOS,
  GIT_HTTP_EXPORT_ALL: "1",
};
const line = (v: string) => !/[\r\n]/.test(v);
const digits = (v: string) => /^\d{1,15}$/.test(v);
const ENV_CHECKED: Readonly<Record<string, (v: string) => boolean>> = {
  GIT_PROTOCOL: (v) => /^[\w.:=-]{0,64}$/.test(v),
  PATH_INFO: (v) => /^\/[0-9a-f-]{36}\.git\/[\w./-]{1,64}$/.test(v) && !v.includes(".."),
  REQUEST_METHOD: (v) => v === "GET" || v === "POST",
  QUERY_STRING: (v) => /^[\w.=&%-]{0,256}$/.test(v),
  CONTENT_TYPE: (v) => /^[\w./+-]{0,128}$/.test(v),
  HTTP_CONTENT_ENCODING: (v) => /^[\w-]{0,32}$/.test(v),
  REMOTE_USER: line,
  ACADEMY_ROOM_BYTES: digits,
  ACADEMY_MAX_FILE_BYTES: digits,
  ACADEMY_MAX_REFS: digits,
  ACADEMY_PROTECTED_REFS: (v) => /^[\w/*.-]{1,128}$/.test(v),
  GIT_INDEX_FILE: inRepos,
  GIT_ALTERNATE_OBJECT_DIRECTORIES: inRepos,
  GIT_AUTHOR_NAME: line,
  GIT_AUTHOR_EMAIL: line,
  GIT_COMMITTER_NAME: line,
  GIT_COMMITTER_EMAIL: line,
};
/** What http-backend may be configured with through GIT_CONFIG_KEY_n / GIT_CONFIG_VALUE_n. */
const CONFIG_CHECKED: Readonly<Record<string, (v: string) => boolean>> = {
  "core.hooksPath": (v) => v === HOOKS,
  "http.receivepack": (v) => v === "true" || v === "false",
  "http.uploadpack": (v) => v === "true",
  "receive.fsckObjects": (v) => v === "true",
  "receive.maxInputSize": digits,
  "uploadpack.allowFilter": (v) => v === "true",
  "safe.directory": (v) => v === "*",
};

/** Where the subcommand starts after the global options (only the git directory and two fixed settings), or why not. */
function afterGlobalOptions(args: string[]): number | string {
  let i = 0;
  while (i < args.length && args[i]!.startsWith("-")) {
    const [option, value] = [args[i]!, args[i + 1]];
    if (option === "-c" && value !== undefined && GLOBAL_CONFIG.has(value)) i += 2;
    else if ((option === "--git-dir" || option === "-C") && value !== undefined && inRepos(value)) i += 2;
    else return `args: ${option.slice(0, 40)} is not allowed here`;
  }
  return i;
}

/** Whether the subcommand's rule allows an option: one of its flags, or one of its prefixes. */
const optionAllowed = (rule: Rule, a: string): boolean | undefined =>
  rule.flags?.includes(a) ||
  rule.prefixes?.some((p) => a.startsWith(p) && (p !== "--receive-pack=" || RECEIVE_PACK.test(a)));

/** The subcommand's positional arguments after its options and valued options are checked, or why not. */
function positionalArgs(rule: Rule, command: string, args: string[], i: number): string[] | string {
  const positional: string[] = [];
  let paths = false;
  for (let j = i + 1; j < args.length; j++) {
    const a = args[j]!;
    if (paths) {
      if (!a || /[\r\n]/.test(a)) return "args: a path must be one line";
      continue;
    }
    if (a === "--" && rule.paths) {
      paths = true;
      continue;
    }
    const valued = rule.valued?.[a];
    if (valued) {
      const v = args[++j];
      if (v === undefined || !valued(v)) return `args: ${a} with this value is not allowed`;
      continue;
    }
    if (a.startsWith("-") && a !== "-") {
      const ok = optionAllowed(rule, a);
      if (!ok || /[\r\n]/.test(a)) return `args: git ${command} ${a.slice(0, 40)} is not allowed`;
      continue;
    }
    if (a === "-" && !rule.flags?.includes("-")) return `args: git ${command} - is not allowed`;
    if (a !== "-") positional.push(a);
  }
  return positional;
}

function argsRefusal(args: string[]): string | null {
  const i = afterGlobalOptions(args);
  if (typeof i === "string") return i;
  const command = args[i];
  const rule = command !== undefined ? RULES[command] : undefined;
  if (!rule) return `args: git ${String(command).slice(0, 40)} is not allowed`;
  const positional = positionalArgs(rule, command as string, args, i);
  if (typeof positional === "string") return positional;
  if (positional.length < (rule.min ?? 0) || positional.length > (rule.max ?? Number.POSITIVE_INFINITY))
    return `args: git ${command} takes another number of arguments`;
  const checks = rule.positional ?? [];
  for (const [k, a] of positional.entries()) {
    const check = checks[Math.min(k, checks.length - 1)];
    if (!check || !check(a)) return `args: git ${command} ${a.slice(0, 40)} is not allowed`;
  }
  return null;
}

/** Whether a GIT_CONFIG_KEY_n / GIT_CONFIG_VALUE_n pair is allowed: n below the count, a known key, a fitting value. */
function configPairAllowed(env: Record<string, string>, n: number, count: number): boolean {
  const key = env[`GIT_CONFIG_KEY_${n}`],
    value = env[`GIT_CONFIG_VALUE_${n}`];
  const check = key !== undefined ? CONFIG_CHECKED[key] : undefined;
  return !(n >= count || !check || value === undefined || !check(value));
}

function envRefusal(env: Record<string, string>): string | null {
  const entries = Object.entries(env);
  if (entries.length > MAX_ENV) return "env: too many variables";
  const count = env.GIT_CONFIG_COUNT === undefined ? 0 : Number(env.GIT_CONFIG_COUNT);
  if (!Number.isInteger(count) || count < 0 || count > 16) return "env: GIT_CONFIG_COUNT must be 0 to 16";
  for (const [k, v] of entries) {
    if (typeof v !== "string" || v.length > MAX_VALUE || v.includes("\0"))
      return `env: ${k.slice(0, 40)} must be a string without NUL`;
    if (k === "GIT_CONFIG_COUNT") continue;
    const config = /^GIT_CONFIG_(KEY|VALUE)_(\d{1,2})$/.exec(k);
    if (config) {
      if (!configPairAllowed(env, Number(config[2]), count)) return `env: ${k} is not allowed`;
      continue;
    }
    if (k in ENV_FIXED) {
      if (ENV_FIXED[k] !== v) return `env: ${k} must be ${ENV_FIXED[k]}`;
      continue;
    }
    const check = ENV_CHECKED[k];
    if (!check) return `env: ${k.slice(0, 40)} is not allowed`;
    if (!check(v)) return `env: ${k} has a value that is not allowed`;
  }
  return null;
}

/** Why a call is refused, or null when it may run. */
export function refusal(call: unknown): string | null {
  if (!call || typeof call !== "object") return "not a call";
  const { args, env } = call as Partial<GateCall>;
  if (!Array.isArray(args) || !args.length || args.length > MAX_ARGS) return "args: 1 to 64 strings";
  for (const a of args)
    if (typeof a !== "string" || a.length > MAX_VALUE || a.includes("\0"))
      return "args: strings without NUL, at most 8192 characters";
  if (!env || typeof env !== "object" || Array.isArray(env)) return "env: an object";
  return argsRefusal(args) ?? envRefusal(env);
}

const frame = (channel: number, data: Buffer) => {
  const head = Buffer.alloc(5);
  head[0] = channel;
  head.writeUInt32BE(data.length, 1);
  return Buffer.concat([head, data]);
};

/** How the gate runs: its socket, the docker command and container, and the user git runs as. */
export interface GateOptions {
  socket: string;
  /** The docker command (with arguments before `exec`, for tests) and the container git runs in. */
  docker: string | string[];
  container: string;
  /** Group that may connect (the API's); the socket is 0660 root:group. */
  gid?: number;
  /** "<uid>:<gid>" git runs as in the container, always given: never the image's user, never root. */
  user: string;
  log?: { warn(obj: unknown, msg?: string): void };
}

/** Starts the gate (as root, from gate-cli.ts). */
export async function startGate(opts: GateOptions): Promise<Server> {
  const [uid, gid] = opts.user.split(":").map(Number);
  if (!/^\d+:\d+$/.test(opts.user) || !uid || !gid) throw new Error("the gate's user must be <uid>:<gid> and not root");
  let calls = 0;
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    if (calls >= MAX_CALLS) {
      socket.write(frame(STDERR, Buffer.from("academy-git-gate: too many calls at once\n")));
      return void socket.end(frame(EXIT, Buffer.from(JSON.stringify({ code: 128 }))));
    }
    calls++;
    socket.once("close", () => calls--);
    serve(socket, opts);
  });
  if (process.platform !== "win32") await rm(opts.socket, { force: true });
  await new Promise<void>((done, failed) => server.once("error", failed).listen(opts.socket, () => done()));
  if (process.platform !== "win32") {
    await chmod(opts.socket, 0o660);
    if (opts.gid !== undefined) await chown(opts.socket, 0, opts.gid);
  }
  return server;
}

/** Calls a handler for each whole frame in the data of a stream. */
function frames(on: (channel: number, data: Buffer) => void): (chunk: Buffer) => void {
  let buffer: Buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    while (buffer.length >= 5) {
      const length = buffer.readUInt32BE(1);
      if (buffer.length < 5 + length) break;
      const channel = buffer[0]!,
        data = buffer.subarray(5, 5 + length);
      buffer = buffer.subarray(5 + length);
      on(channel, data);
    }
  };
}

function serve(socket: Socket, opts: GateOptions) {
  let header = Buffer.alloc(0);
  let child: ChildProcessWithoutNullStreams | null = null;
  let finished = false;
  const finish = (code: number | null, message?: string) => {
    if (finished || socket.destroyed) return;
    finished = true;
    if (message) socket.write(frame(STDERR, Buffer.from(`academy-git-gate: ${message}\n`)));
    socket.end(frame(EXIT, Buffer.from(JSON.stringify({ code }))));
  };
  const fail = (message: string) => finish(128, message);
  const input = frames((channel, data) => {
    if (!child) return;
    if (channel === INPUT_END) return void child.stdin.end();
    if (channel !== INPUT || child.stdin.write(data)) return;
    socket.pause();
    child.stdin.once("drain", () => socket.resume());
  });
  const start = (call: GateCall, rest: Buffer) => {
    const vars = Object.entries(call.env).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
    // The arguments follow "git": they are git's, never docker's.
    const [command, ...before] = typeof opts.docker === "string" ? [opts.docker] : opts.docker;
    const proc = spawn(
      command!,
      [...before, "exec", "-i", "--user", opts.user, ...vars, opts.container, "git", ...call.args],
      { stdio: "pipe" },
    );
    child = proc;
    const timer = setTimeout(() => proc.kill("SIGKILL"), CALL_TIMEOUT_MS);
    proc.stdout.on("data", (c: Buffer) => void (finished || socket.write(frame(STDOUT, c))));
    proc.stderr.on("data", (c: Buffer) => void (finished || socket.write(frame(STDERR, c))));
    proc.stdin.on("error", () => {});
    proc.on("error", (err) => {
      clearTimeout(timer);
      fail(`docker failed: ${err.message}`);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      finish(code);
    });
    if (rest.length) input(rest);
  };
  socket.on("data", (chunk: Buffer) => {
    if (child || finished) return void (child && input(chunk));
    header = Buffer.concat([header, chunk]);
    const end = header.indexOf(0x0a);
    if (end < 0) {
      if (header.length > MAX_HEADER) fail("the call is too long");
      return;
    }
    let call: unknown;
    try {
      call = JSON.parse(header.subarray(0, end).toString("utf8"));
    } catch {
      return fail("the call is no JSON");
    }
    const why = refusal(call);
    if (why) return fail(why);
    start(call as GateCall, header.subarray(end + 1));
  });
  socket.on("error", () => child?.kill("SIGKILL"));
  socket.on("close", () => {
    if (child && child.exitCode === null) child.kill("SIGKILL");
  });
}

/**
 * git through the gate, shaped like a child process: `stdin`, `stdout`, `stderr`, `kill()` and the
 * events `error` and `close` (with the exit code).
 */
export function gateSpawn(
  socketPath: string,
  args: string[],
  env: Record<string, string>,
): ChildProcessWithoutNullStreams {
  const child = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    kill: () => boolean;
    exitCode: number | null;
  };
  const stdin = new PassThrough(),
    stdout = new PassThrough(),
    stderr = new PassThrough();
  Object.assign(child, { stdin, stdout, stderr, exitCode: null });
  const socket = connect({ path: socketPath });
  let closed = false;
  const close = (code: number | null) => {
    if (closed) return;
    closed = true;
    child.exitCode = code;
    stdout.end();
    stderr.end();
    child.emit("exit", code, null);
    child.emit("close", code, null);
  };
  child.kill = () => {
    socket.destroy();
    close(null);
    return true;
  };
  socket.once("connect", () => {
    socket.write(JSON.stringify({ args, env }) + "\n");
    stdin.on("data", (c: Buffer) => {
      if (!socket.write(frame(INPUT, c))) {
        stdin.pause();
        socket.once("drain", () => stdin.resume());
      }
    });
    stdin.on("end", () => void (socket.destroyed || socket.write(frame(INPUT_END, Buffer.alloc(0)))));
  });
  socket.on(
    "data",
    frames((channel, data) => {
      if (channel === STDOUT) stdout.write(data);
      else if (channel === STDERR) stderr.write(data);
      else if (channel === EXIT) close((JSON.parse(data.toString("utf8")) as { code: number | null }).code);
    }),
  );
  socket.on("error", (err) => {
    if (closed) return;
    child.emit("error", new Error(`the Git gate can't be reached (${socketPath}): ${err.message}`));
    close(null);
  });
  socket.on("close", () => close(null));
  return child as unknown as ChildProcessWithoutNullStreams;
}

/**
 * One harmless real call through the gate, for the deploy's split check (ADR 0265): a throwaway
 * bare repository made and its HEAD read back (allowed), and a subcommand the gate doesn't list
 * (refused). The caller removes `repository` afterwards.
 */
export async function probeGate(
  socketPath: string,
  name = `.split-check-${Date.now().toString(36)}`,
): Promise<{ ok: boolean; allowed: string; refused: string; repository: string }> {
  const env = { GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", HOME: "/tmp" };
  const run = (args: string[]) =>
    new Promise<{ code: number | null; out: string; err: string }>((done) => {
      const child = gateSpawn(socketPath, args, env);
      let out = "",
        err = "";
      child.stdout.on("data", (c: Buffer) => (out += c.toString()));
      child.stderr.on("data", (c: Buffer) => (err += c.toString()));
      child.on("error", (e) => (err += e.message));
      child.on("close", (code) => done({ code, out: out.trim(), err: err.trim().split("\n").pop() ?? "" }));
      child.stdin.end();
    });
  const repository = `${REPOS}/${name}.git`;
  const init = await run(["init", "-q", "--bare", "--initial-branch=main", repository]);
  const head = init.code === 0 ? await run(["--git-dir", repository, "symbolic-ref", "HEAD"]) : init;
  const config = await run(["config", "--list"]);
  const allowedOk = init.code === 0 && head.code === 0 && head.out === "refs/heads/main";
  const refusedOk = config.code !== 0 && config.err.includes("is not allowed");
  return {
    ok: allowedOk && refusedOk,
    allowed: `git init --bare + symbolic-ref HEAD: exit ${head.code}, ${allowedOk ? head.out : head.err || head.out || "no answer"}`,
    refused: `git config --list: exit ${config.code}, ${config.err || config.out || "no answer"}`,
    repository,
  };
}

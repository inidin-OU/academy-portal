/*
 * A stand-in for a lab node in the API's tests: the script a node's session runs for Git in a session
 * (ADR 0195), as the lab node's src/sandbox/session-host.ts has it (Academy-lab-node, ADR 0497).
 */
export const GIT_IN_SCRIPT = [
  "set -e",
  "cd /workspace",
  'git config --global user.name "$ACADEMY_GIT_NAME"',
  'git config --global user.email "$ACADEMY_GIT_EMAIL"',
  "git config --global init.defaultBranch main",
  "git config --global safe.directory '*'",
  "rm -rf .data/origin.git && git init -q --bare .data/origin.git",
  "if [ -s .data/academy-in.bundle ]; then git -C .data/origin.git fetch -q /workspace/.data/academy-in.bundle '+refs/heads/*:refs/heads/*' '+refs/tags/*:refs/tags/*'; fi",
  "rm -f .data/academy-in.bundle",
  "git -C .data/origin.git symbolic-ref HEAD refs/heads/main",
  "fresh=; if [ ! -d .git ]; then git init -q -b main; fresh=1; fi",
  // The platform's folders in the working folder are no part of the project's history.
  'mkdir -p .git/info && for p in /.data/ /.home/; do grep -qxF "$p" .git/info/exclude 2>/dev/null || echo "$p" >> .git/info/exclude; done',
  "if git remote get-url origin >/dev/null 2>&1; then git remote set-url origin /workspace/.data/origin.git; else git remote add origin /workspace/.data/origin.git; fi",
  "git fetch -q --prune --tags origin",
  'if [ -n "$fresh" ] && git rev-parse -q --verify refs/remotes/origin/main >/dev/null; then git checkout -q -f -B main origin/main; git branch -q -u origin/main main; fi',
  "echo ready",
].join("\n");

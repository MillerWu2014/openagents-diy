"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// Git owns both snapshots and comparisons. All index writes and blobs
// created by git apply live in a disposable directory, never in the repo.
function changes(root, { capture = false, baseline = null } = {}) {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    LC_ALL: "C",
  };
  // A desktop process launched from a Git hook can inherit another repo.
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ])
    delete env[key];
  const deadline = Date.now() + (capture ? 3000 : 12000);
  function git(args, input) {
    const timeout = deadline - Date.now();
    if (timeout <= 0) throw Error("读取变更超时");
    const result = spawnSync(
      "git",
      ["-c", "core.quotePath=false", "-c", "core.fsmonitor=false", ...args],
      {
        cwd: root,
        env,
        input,
        timeout,
        maxBuffer: 6 * 1024 * 1024,
        windowsHide: true,
      },
    );
    if (result.error?.code === "ENOBUFS")
      throw Error("差异超过 6 MB，请在 Git 中查看");
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw Error(result.stderr.toString().trim() || "Git 读取失败");
    return result.stdout;
  }
  let top;
  try {
    top = git(["rev-parse", "--show-toplevel"]).toString().trimEnd();
  } catch (e) {
    if (e.message.includes("not a git repository")) return { repo: false };
    throw e;
  }
  const prefix = git(["rev-parse", "--show-prefix"]).toString().trimEnd();
  const objects = git([
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "objects",
  ])
    .toString()
    .trimEnd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentteams-diff-"));
  try {
    env.GIT_INDEX_FILE = path.join(dir, "index");
    env.GIT_OBJECT_DIRECTORY = path.join(dir, "objects");
    fs.mkdirSync(env.GIT_OBJECT_DIRECTORY);
    env.GIT_ALTERNATE_OBJECT_DIRECTORIES = objects;
    let head = baseline?.head;
    if (!baseline) {
      head = git(["rev-parse", "--revs-only", "HEAD"]).toString().trim();
    }
    if (head && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head))
      throw Error("无效的 Git 基线");
    git(["read-tree", head || "--empty"]);
    if (baseline?.patch) {
      git(
        [
          "-C",
          top,
          "apply",
          "--cached",
          "--whitespace=nowarn",
          ...(prefix ? ["--directory=" + prefix] : []),
          "-",
        ],
        Buffer.from(baseline.patch, "base64"),
      );
    }
    // Include new files without staging their contents or losing deletions.
    git(["add", "--intent-to-add", "--ignore-removal", "--", "."]);
    const diff = git([
      "diff",
      "--relative",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--ita-invisible-in-index",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "--unified=3",
      ...(capture ? ["--binary", "--full-index"] : []),
      "--",
      ".",
    ]);
    return capture
      ? { repo: true, head, patch: diff.toString("base64") }
      : { repo: true, patch: diff.toString("utf8") };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
module.exports = { changes };

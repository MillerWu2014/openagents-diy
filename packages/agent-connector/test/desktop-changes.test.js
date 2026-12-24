"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { changes } = require("../src/desktop-changes.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "git-changes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  const root = path.join(dir, "子 项目");
  fs.mkdirSync(root);
  const write = (file, text) => fs.writeFileSync(path.join(root, file), text);
  const commit = () => {
    git("add", "-A");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-qm",
      "fixture",
    );
  };
  return { dir, root, git, write, commit };
}
test("Git compares to the pre-turn snapshot without touching the user's index", (t) => {
  const { dir, root, git, write, commit } = fixture(t);
  write("a.txt", "original\n");
  write("delete.txt", "bye\n");
  commit();
  write("a.txt", "before\n");
  git("add", "-A");
  write("pre.txt", "unchanged\n");
  write("untracked.txt", "original\n");
  const baseline = changes(root, { capture: true });
  assert.equal(changes(root, { baseline }).patch, "");
  write("a.txt", "after\n");
  write("untracked.txt", "changed\n");
  write("新 名字.md", "new\n");
  fs.unlinkSync(path.join(root, "delete.txt"));
  fs.writeFileSync(path.join(dir, "outside.txt"), "outside");
  const old = git("status", "--porcelain");
  const { patch } = changes(root, { baseline });
  assert.match(patch, /-before\n\+after/);
  assert.match(patch, /-original\n\+changed/);
  assert.match(patch, /新 名字.md/);
  assert.match(patch, /deleted file mode/);
  assert.doesNotMatch(patch, /outside|pre.txt/);
  assert.equal(git("status", "--porcelain"), old);
  assert.match(changes(root).patch, /-original\n\+after/);
  commit();
  assert.equal(changes(root).patch, "");
  assert.equal(changes(root, { baseline }).patch, patch);
});
test("Git handles an unborn branch, binary additions, ignored files and empty files", (t) => {
  const { root, write } = fixture(t);
  write(".gitignore", "ignored\n");
  write("ignored", "no");
  write("empty", "");
  write("asset.png", Buffer.from([0, 1, 2]));
  const result = changes(root);
  assert.match(result.patch, /Binary files/);
  assert.match(result.patch, /b\/empty/);
  assert.doesNotMatch(result.patch, /b\/ignored/);
  const baseline = changes(root, { capture: true });
  assert.equal(changes(root, { baseline }).patch, "");
});

test("bridge limits changes to the bound project and handles non-Git directories", async (t) => {
  const { execute } = require("../src/desktop-bridge.cjs");
  const { dir, root, write } = fixture(t);
  const project = { slug: "dev", directory: root };
  t.mock.method(global, "fetch", async () => ({
    ok: true,
    json: async () => ({ data: [project] }),
  }));
  await assert.rejects(
    execute("changes", { project: { slug: "dev", directory: dir } }),
    /项目目录/,
  );
  const baseline = await execute("changes", { project, capture: true });
  write("added.md", "hello");
  assert.match(
    (await execute("changes", { project, baseline })).patch,
    /\+hello/,
  );
  fs.renameSync(path.join(dir, ".git"), path.join(dir, "not-git"));
  assert.deepEqual(await execute("changes", { project }), { repo: false });
});

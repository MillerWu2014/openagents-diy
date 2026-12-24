import { expect, it } from "vitest";
import { folderHasChanges, parseChanges } from "./ChangePanel";
import { html } from "diff2html";

it("uses Git file flags and preserves old/new numbers across hunks", () => {
  const files = parseChanges(`diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -2,2 +2,3 @@
 keep
-old
+new
+<script>example()</script>
@@ -22 +23 @@
-removed
+replaced
diff --git a/新 文件.txt b/新 文件.txt
new file mode 100644
--- /dev/null
+++ b/新 文件.txt
@@ -0,0 +1 @@
+hello
diff --git a/gone.js b/gone.js
deleted file mode 100644
--- a/gone.js
+++ /dev/null
@@ -1 +0,0 @@
-bye
`);
  expect(
    files.map((f) => [f.path, f.kind, f.diff.addedLines, f.diff.deletedLines]),
  ).toEqual([
    ["src/a.ts", "modified", 3, 2],
    ["新 文件.txt", "added", 1, 0],
    ["gone.js", "deleted", 0, 1],
  ]);
  const file = files[0].diff;
  expect(file.blocks[1].lines[0].oldNumber).toBe(22);
  expect(file.blocks[1].lines[1].newNumber).toBe(23);
  const output = html([file], { drawFileList: false, matching: "lines" });
  expect(output).toContain("d2h-ins");
  expect(output).toContain("d2h-del");
  expect(output).not.toContain("<script>");
});
it("keeps binary and empty files without inventing text changes", () => {
  const files = parseChanges(`diff --git a/photo.png b/photo.png
new file mode 100644
index 0000000..fe34234
Binary files /dev/null and b/photo.png differ
diff --git a/blank b/blank
new file mode 100644
index 0000000..e69de29
`);
  expect(files[0].diff.isBinary).toBe(true);
  expect(files[1].kind).toBe("added");
  expect(parseChanges("")).toEqual([]);
});
it("detects whether a directory contains any changed file without prefix collisions", () => {
  const changed = [
    "workspace/frontend/minimal/App.tsx",
    "packages/agent-connector/src/cli-models.js",
  ];
  expect(folderHasChanges("workspace", changed)).toBe(true);
  expect(folderHasChanges("workspace/frontend/minimal", changed)).toBe(true);
  expect(folderHasChanges("packages/agent", changed)).toBe(false);
  expect(folderHasChanges("docs", changed)).toBe(false);
});

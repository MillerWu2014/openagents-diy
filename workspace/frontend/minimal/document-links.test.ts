import { expect, it } from "vitest";
import {
  documentLink,
  isDocumentLinkHref,
  matchingFile,
  projectRelativePath,
} from "./document-links";
const endpoint = "http://127.0.0.1:18765";
it("resolves relative, encoded, and native document paths without navigating", () => {
  expect(documentLink("./规格%20说明.md#input", endpoint)).toEqual({
    path: "./规格 说明.md",
  });
  expect(documentLink("sandbox:/mnt/data/spec.md", endpoint)).toEqual({
    path: "/mnt/data/spec.md",
  });
  expect(documentLink("file:///Users/me/.teams/spec.md", endpoint)).toEqual({
    path: "/Users/me/.teams/spec.md",
  });
  expect(
    documentLink("file:///Users/me/repo/src/a.ts#L10-L20", endpoint),
  ).toEqual({
    path: "/Users/me/repo/src/a.ts",
  });
  expect(documentLink("file:///C:/repo/src/a.ts", endpoint)).toEqual({
    path: "C:/repo/src/a.ts",
  });
  expect(documentLink("/v1/files/file%201?token=old", endpoint)).toEqual({
    fileId: "file 1",
    path: "file 1",
  });
  expect(documentLink(`${endpoint}/v1/files/abc`, endpoint)?.fileId).toBe(
    "abc",
  );
});
it("distinguishes document file links from web URLs, anchors, and mentions", () => {
  for (const href of [
    "file:///Users/me/repo/a.ts",
    "sandbox:/mnt/data/spec.md",
    "./spec.md",
    "packages/app/index.ts",
    "/v1/files/abc",
    "http://127.0.0.1:18765/v1/files/abc",
  ]) {
    expect(isDocumentLinkHref(href)).toBe(true);
  }
  for (const href of [
    "https://example.com/docs",
    "//example.com/file.md",
    "mailto:test@example.com",
    "#section",
    "mention:codex",
    "",
  ]) {
    expect(isDocumentLinkHref(href)).toBe(false);
  }
});
it("computes project-relative paths and rejects paths outside the project root", () => {
  expect(
    projectRelativePath(
      "/Users/me/repo",
      "/Users/me/repo/packages/agent-connector/src/cli-models.js",
    ),
  ).toBe("packages/agent-connector/src/cli-models.js");
  expect(projectRelativePath("/Users/me/repo/", "/Users/me/repo")).toBe("");
  expect(projectRelativePath("/Users/me/repo", "./AGENTS.md")).toBe(
    "AGENTS.md",
  );
  expect(
    projectRelativePath("/Users/me/repo", "/Users/me/other/secret.txt"),
  ).toBeNull();
  expect(projectRelativePath("/Users/me/repo", "../secret.txt")).toBeNull();
});
it("never treats another server or an executable scheme as an authenticated artifact", () => {
  for (const url of [
    "https://evil.test/v1/files/abc",
    "//evil.test/spec.md",
    "javascript:alert(1)",
    "data:text/html,test",
    "#input",
  ])
    expect(documentLink(url, endpoint)).toBeNull();
});
it("finds generated attachment filenames while refusing ambiguous basenames", () => {
  const files = [
    {
      id: "1",
      filename:
        "people/local@localhost/20261209_024424_foreign_object_detection_io_spec.md",
    },
  ];
  expect(matchingFile(files, "foreign_object_detection_io_spec.md")?.id).toBe(
    "1",
  );
  expect(matchingFile(files, files[0].filename)?.id).toBe("1");
  expect(
    matchingFile(
      [
        ...files,
        { id: "2", filename: "other/foreign_object_detection_io_spec.md" },
      ],
      "foreign_object_detection_io_spec.md",
    ),
  ).toBeUndefined();
});

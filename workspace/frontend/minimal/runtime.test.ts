import { expect, it } from "vitest";
import { runtimeGaps } from "./runtime";

it("asks only for what is missing, and skips Python once the API is up", () => {
  expect(
    runtimeGaps({ node: false, python: false, pythonReady: false }, false),
  ).toEqual({ node: true, python: true, packages: false });
  expect(
    runtimeGaps({ node: true, python: true, pythonReady: false }, false),
  ).toEqual({ node: false, python: false, packages: true });
  expect(
    runtimeGaps({ node: false, python: false, pythonReady: false }, true),
  ).toEqual({ node: true, python: false, packages: false });
  expect(
    runtimeGaps({ node: true, python: true, pythonReady: true }, false),
  ).toEqual({ node: false, python: false, packages: false });
});

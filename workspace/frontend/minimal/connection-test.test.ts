import { describe, expect, it } from "vitest";
import { connectionTestState } from "./connection-test";
describe("connection test verdict", () => {
  it("shows success only after a successful live probe", () => {
    expect(
      connectionTestState({ ok: true, method: "api", message: "Passed" })
        .status,
    ).toBe("passed");
  });
  it("does not present static checks as a successful connection", () => {
    expect(
      connectionTestState({
        ok: true,
        method: "none",
        message: "Static checks passed",
      }),
    ).toMatchObject({ status: "unverified", staticOnly: true });
    expect(
      connectionTestState({ ok: null, method: "cli", message: "Unknown" })
        .status,
    ).toBe("unverified");
  });
  it("preserves failures and the diagnostic message", () => {
    expect(
      connectionTestState({
        ok: false,
        method: "none",
        message: "Authorization required",
      }),
    ).toMatchObject({ status: "failed", message: "Authorization required" });
  });
});

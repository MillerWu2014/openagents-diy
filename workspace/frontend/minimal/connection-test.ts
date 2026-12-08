export interface ConnectionTestResult {
  ok: boolean | null;
  method: string;
  message: string;
}
export type ConnectionTestState =
  | { status: "testing" }
  | {
      status: "passed" | "failed" | "unverified";
      message: string;
      staticOnly: boolean;
    };
export function connectionTestState(
  result: ConnectionTestResult,
): ConnectionTestState {
  const staticOnly = result.method === "none";
  return {
    status:
      result.ok === false
        ? "failed"
        : result.ok === true && !staticOnly
          ? "passed"
          : "unverified",
    message: result.message,
    staticOnly,
  };
}

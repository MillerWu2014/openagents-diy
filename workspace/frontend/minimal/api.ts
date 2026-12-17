import { translate } from "./language";
const t = (text: string, values?: Record<string, unknown>) =>
  translate(text, undefined, values);
import { WorkspaceApi } from "../lib/api";
export const API_BASE = "http://127.0.0.1:18765";
export interface Project {
  slug: string;
  name: string;
  token: string;
  directory: string;
  endpoint?: string;
  bearer?: string;
  memberEmail?: string;
}
export interface LocalAgent {
  name: string;
  label: string;
  type: string;
  installed: boolean;
  ready: boolean;
  enabled: boolean;
  status: string;
  directory: string;
}
export interface DeviceStatus {
  running: boolean;
  hostname: string;
  defaultDirectory: string;
  agents: LocalAgent[];
  /** Slug the connector used when listing `projectAgents`. */
  projectSlug?: string | null;
  /** Agent names bound to `projectSlug`. Empty when that project has none. */
  projectAgents?: string[];
}
export async function local<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${API_BASE}/v1/local${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const value = await res.json();
  if (!res.ok || (value.code && value.code !== 200 && value.code !== 0))
    throw new Error(
      value.message || t("\u8BF7\u6C42\u5931\u8D25 ({0})", { "0": res.status }),
    );
  return value.data as T;
}
export function projectApi(project: Project) {
  const client = new WorkspaceApi(project.endpoint || API_BASE);
  client.configure(project.slug, project.token, project.bearer);
  return client;
}
export function nativeAvailable() {
  return "__TAURI_INTERNALS__" in window;
}
export async function native<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (!nativeAvailable())
    throw new Error(
      t(
        "\u6B64\u64CD\u4F5C\u9700\u8981\u5728 Tauri \u684C\u9762\u5E94\u7528\u4E2D\u8FD0\u884C",
      ),
    );
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}
export async function chooseDirectory(): Promise<string | null> {
  if (!nativeAvailable()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  return await open({
    directory: true,
    multiple: false,
    title: t("\u9009\u62E9\u9879\u76EE\u5DE5\u4F5C\u76EE\u5F55"),
  });
}
export function parseInvite(value: string): {
  endpoint: string;
  code: string;
} {
  const url = new URL(value);
  if (
    !["agentteams:", "openagents:"].includes(url.protocol) ||
    url.hostname !== "join"
  )
    throw new Error(
      t("\u4E0D\u662F\u6709\u6548\u7684\u9879\u76EE\u4F1A\u8BDD\u9080\u8BF7"),
    );
  const host = url.searchParams.get("host") || "";
  const port = Number(url.searchParams.get("port") || "18765");
  const code = url.searchParams.get("code") || "";
  const pieces = host.split(".").map(Number);
  const privateIp =
    pieces.length === 4 &&
    pieces.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
    (pieces[0] === 10 ||
      (pieces[0] === 192 && pieces[1] === 168) ||
      (pieces[0] === 172 && pieces[1] >= 16 && pieces[1] <= 31) ||
      host === "127.0.0.1");
  if (
    !privateIp ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(code)
  )
    throw new Error(
      t(
        "\u9080\u8BF7\u5FC5\u987B\u6307\u5411\u6709\u6548\u7684\u5C40\u57DF\u7F51\u5730\u5740",
      ),
    );
  return { endpoint: `http://${host}:${port}`, code };
}
export async function inviteRequest<T>(
  endpoint: string,
  code: string,
  displayName?: string,
): Promise<T> {
  const response = await fetch(
    `${endpoint}/v1/invites/${encodeURIComponent(code)}${displayName ? "/accept" : ""}`,
    {
      method: displayName ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: displayName ? JSON.stringify({ displayName }) : undefined,
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      result.message || t("\u65E0\u6CD5\u8BFB\u53D6\u9879\u76EE\u9080\u8BF7"),
    );
  return result.data;
}

import { describe, expect, it, vi, afterEach } from "vitest";
import { parseInvite, projectApi } from "./api";
afterEach(() => vi.unstubAllGlobals());
describe("LAN conversation invitations", () => {
  it.each(["agentteams", "openagents"])(
    "accepts %s invitations and keeps the code separate from the endpoint",
    (scheme) => {
      expect(
        parseInvite(
          `${scheme}://join?host=192.168.1.24&port=18765&code=abcdefghijklmnop`,
        ),
      ).toEqual({
        endpoint: "http://192.168.1.24:18765",
        code: "abcdefghijklmnop",
      });
    },
  );
  it.each([
    "agentteams://join?host=example.com&code=abcdefghijklmnop",
    "agentteams://join?host=8.8.8.8&code=abcdefghijklmnop",
    "https://192.168.1.24/join",
    "agentteams://join?host=192.168.1.24&code=short",
    "agentteams://join?host=192.168.1.24&port=0&code=abcdefghijklmnop",
  ])("rejects malformed or non-LAN invitations: %s", (value) =>
    expect(() => parseInvite(value)).toThrow(),
  );
  it("does not reuse a project token after switching contexts", async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { channels: [], agents: [] } }),
    });
    vi.stubGlobal("fetch", fetch);
    const a = projectApi({
      slug: "a",
      name: "A",
      directory: "",
      token: "token-a",
    });
    const b = projectApi({
      slug: "b",
      name: "B",
      directory: "",
      token: "token-b",
    });
    await Promise.all([a.discover(), b.discover()]);
    expect(fetch.mock.calls[0][1].headers["X-Workspace-Token"]).toBe("token-a");
    expect(fetch.mock.calls[1][1].headers["X-Workspace-Token"]).toBe("token-b");
  });
  it("uses only the invited member credential on a remote project", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ data: {} }) });
    vi.stubGlobal("fetch", fetch);
    await projectApi({
      slug: "project",
      name: "Remote",
      directory: "",
      token: "",
      endpoint: "http://192.168.1.24:18765",
      bearer: "member-token",
    }).getWorkspace();
    expect(fetch.mock.calls[0][0]).toBe(
      "http://192.168.1.24:18765/v1/workspaces/project",
    );
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer member-token",
    );
    expect(fetch.mock.calls[0][1].headers["X-Workspace-Token"]).toBeUndefined();
  });
});

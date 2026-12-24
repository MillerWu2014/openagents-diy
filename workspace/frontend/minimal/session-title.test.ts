import { describe, expect, it } from "vitest";
import { deriveSessionTitle, isDefaultSessionTitle } from "./session-title";

describe("session-title", () => {
  it("recognizes default Chinese and English session titles", () => {
    expect(isDefaultSessionTitle("")).toBe(true);
    expect(isDefaultSessionTitle(null)).toBe(true);
    expect(isDefaultSessionTitle("新会话")).toBe(true);
    expect(isDefaultSessionTitle("新建会话")).toBe(true);
    expect(isDefaultSessionTitle("未命名会话")).toBe(true);
    expect(isDefaultSessionTitle("New chat")).toBe(true);
    expect(isDefaultSessionTitle("New Thread")).toBe(true);
    expect(isDefaultSessionTitle("Session 1")).toBe(true);
    expect(isDefaultSessionTitle("登录页重构")).toBe(false);
  });

  it("strips leading @agent mentions and keeps the first meaningful line", () => {
    expect(
      deriveSessionTitle(
        "@antigravity-7abf333d 帮我修复侧边栏文件预览的样式问题\n顺便跑一下测试",
        [],
        { knownAgents: ["antigravity-7abf333d"] },
      ),
    ).toBe("帮我修复侧边栏文件预览的样式问题");
  });

  it("keeps email addresses intact and unwraps markdown links and heading markers", () => {
    expect(
      deriveSessionTitle("## 修复 [登录文档](file:///docs/login.md) 与 user@example.com 的校验"),
    ).toBe("修复 登录文档 与 user@example.com 的校验");
  });

  it("falls back to cleaned attachment filename when message text is empty", () => {
    expect(
      deriveSessionTitle("", [
        { filename: "uploaded_files/20261224_124340_screenshot-20261224-204340.png" },
      ]),
    ).toBe("screenshot-20261224-204340.png");
  });

  it("truncates long titles cleanly", () => {
    const title = deriveSessionTitle(
      "这是一个非常非常长的新建会话首条消息用来测试自动命名截断逻辑是否正常",
      [],
      { maxLength: 20 },
    );
    expect(title).toBe("这是一个非常非常长的新建会话首条消息用来…");
  });
});

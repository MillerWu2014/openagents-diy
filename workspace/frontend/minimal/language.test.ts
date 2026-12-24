import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { english } from "./translations";
import {
  getLanguage,
  LANGUAGES,
  resolveLanguage,
  saveLanguage,
  translate,
} from "./language";
afterEach(() => vi.unstubAllGlobals());
describe("interface languages", () => {
  it("offers only English and Simplified Chinese and resolves system variants", () => {
    expect(LANGUAGES).toEqual(["en", "zh-CN"]);
    expect(resolveLanguage(null, ["zh-TW"])).toBe("zh-CN");
    expect(resolveLanguage(null, ["en-GB"])).toBe("en");
    expect(resolveLanguage("fr", ["de-DE"])).toBe("en");
    expect(resolveLanguage("zh-CN", ["en-US"])).toBe("zh-CN");
  });
  it("remembers manual selection and tolerates unavailable storage", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key),
      setItem: (key: string, value: string) => data.set(key, value),
    });
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    saveLanguage("zh-CN");
    expect(getLanguage()).toBe("zh-CN");
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("Denied");
      },
    });
    expect(getLanguage()).toBe("en");
  });
  it("translates owned UI copy without changing interpolated user content", () => {
    expect(translate("配置 {0}", "en", { 0: "我的 Agent /abc" })).toBe(
      "Configure 我的 Agent /abc",
    );
    expect(translate("请填写 API_KEY", "en")).toBe("Enter API_KEY");
    expect(translate("App settings", "zh-CN")).toBe("应用设置");
    expect(translate("用户的会话内容", "en")).toBe("用户的会话内容");
  });
  it("covers every static translated UI string", () => {
    const missing = new Set<string>();
    for (const name of [
      "App.tsx",
      "Composer.tsx",
      "ExecutionTrail.tsx",
      "Views.tsx",
      "Modals.tsx",
      "ConnectAgents.tsx",
      "SkillsHub.tsx",
      "MessageAssignment.tsx",
      "components.tsx",
      "Markdown.tsx",
      "api.ts",
    ]) {
      const file = ts.createSourceFile(
        name,
        readFileSync(new URL(name, import.meta.url), "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const visit = (node: ts.Node) => {
        if (
          ts.isCallExpression(node) &&
          node.expression.getText(file) === "t" &&
          node.arguments[0] &&
          ts.isStringLiteral(node.arguments[0])
        ) {
          const key = node.arguments[0].text;
          if (/\p{Script=Han}/u.test(key) && !Object.hasOwn(english, key))
            missing.add(key);
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect([...missing]).toEqual([]);
  });
});

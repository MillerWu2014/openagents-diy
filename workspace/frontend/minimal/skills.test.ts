import { describe, expect, it } from "vitest";
import {
  mergeSkillCatalog,
  skillInstallState,
  compatibleSkillAgent,
} from "./skills";
import { BUILTIN_SKILLS } from "./skill-catalog";
import type { RegistrySkill, WorkspaceAgent } from "../lib/types";
describe("restored Skill Hub", () => {
  it("retains all previous skills and bilingual descriptions without remote images", () => {
    expect(BUILTIN_SKILLS).toHaveLength(67);
    expect(new Set(BUILTIN_SKILLS.map((s) => s.id)).size).toBe(67);
    expect(
      BUILTIN_SKILLS.every(
        (s) => s.description && s.descriptionZh && s.sourceRepo,
      ),
    ).toBe(true);
  });
  it("keeps upstream install IDs and merges registry versions without duplicate cards", () => {
    const result = mergeSkillCatalog([
      {
        id: "registry-id",
        slug: "claude-api",
        name: "Claude API",
        namespace: "anthropic",
        category: "ai-ml",
        tags: [],
        latestVersion: {
          id: "v2",
          sourceMode: "upstream_pointer",
          version: "2",
        },
      } as unknown as RegistrySkill,
    ]);
    expect(result).toHaveLength(67);
    expect(result[0]).toMatchObject({
      id: "registry-id",
      installId: "claude-api",
      versionId: "v2",
    });
    expect(result[0].descriptionZh).toBeTruthy();
  });
  it("adds registry packages and limits mirrored installations to compatible agents", () => {
    const result = mergeSkillCatalog([
      {
        id: "custom-id",
        slug: "new",
        name: "New",
        tags: [],
        latestVersion: { sourceMode: "mirrored" },
      } as unknown as RegistrySkill,
    ]);
    expect(result).toHaveLength(68);
    const skill = result.at(-1)!;
    expect(skill.installId).toBe("custom-id");
    expect(
      compatibleSkillAgent(
        { agentType: "codex" } as unknown as WorkspaceAgent,
        skill,
      ),
    ).toBe(true);
    expect(
      compatibleSkillAgent(
        { agentType: "gemini-cli" } as unknown as WorkspaceAgent,
        skill,
      ),
    ).toBe(false);
  });
  it("uses agent-reported state, treats stalled jobs as retryable, and reads legacy IDs", () => {
    const skill = { id: "registry-id", installId: "claude-api" };
    const agent = {
      enabledSkills: { installed: ["registry-id"] },
    } as unknown as WorkspaceAgent;
    expect(skillInstallState(agent, skill)).toBe("installed");
    agent.enabledSkills = {
      skill_status: { "claude-api": { state: "installing", updated_at: 1000 } },
    };
    expect(skillInstallState(agent, skill, 2000)).toBe("installing");
    expect(skillInstallState(agent, skill, 122000)).toBe("failed");
    agent.enabledSkills = {
      skill_status: { "claude-api": { state: "failed" } },
    };
    expect(skillInstallState(agent, skill)).toBe("failed");
  });
});

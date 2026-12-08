import { BUILTIN_SKILLS } from "./skill-catalog";
import type { RegistrySkill, WorkspaceAgent } from "../lib/types";
export interface HubSkill {
  id: string;
  installId: string;
  name: string;
  description: string;
  descriptionZh?: string;
  category: string;
  tags: string[];
  author: string;
  sourceRepo?: string;
  sourcePath?: string;
  versionId?: string;
  mirrored?: boolean;
}
export function mergeSkillCatalog(registry: RegistrySkill[]): HubSkill[] {
  const rows: HubSkill[] = BUILTIN_SKILLS.map((row) => ({
    ...row,
    installId: row.id,
  }));
  for (const skill of registry) {
    const version = skill.latestVersion;
    const upstream = version?.sourceMode === "upstream_pointer";
    const index = upstream
      ? rows.findIndex((row) => row.id === skill.slug)
      : -1;
    const builtin = index >= 0 ? rows[index] : undefined;
    const row: HubSkill = {
      id: skill.id,
      installId: upstream ? skill.slug : skill.id,
      name: skill.name,
      description:
        skill.summary || skill.description || builtin?.description || "",
      descriptionZh: builtin?.descriptionZh,
      category: skill.category || "custom",
      tags: skill.tags?.length ? skill.tags : builtin?.tags || [],
      author: skill.namespaceName || skill.namespace,
      sourceRepo: version?.sourceRepo || builtin?.sourceRepo,
      sourcePath: version?.sourcePath || builtin?.sourcePath,
      versionId: version?.id,
      mirrored: version?.sourceMode === "mirrored",
    };
    if (index >= 0) rows[index] = row;
    else rows.push(row);
  }
  return rows;
}
export function skillInstallState(
  agent: WorkspaceAgent,
  skill: Pick<HubSkill, "id" | "installId">,
  now = Date.now(),
) {
  const settings = agent.enabledSkills || {};
  const statuses = (settings.skill_status || {}) as Record<
    string,
    { state?: string; updated_at?: number }
  >;
  const keys = [...new Set([skill.installId, skill.id])];
  const entry = keys
    .map((key) => statuses[key])
    .filter(Boolean)
    .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))[0];
  if (entry?.state === "installing")
    return entry.updated_at && now - entry.updated_at > 120000
      ? "failed"
      : "installing";
  if (entry?.state === "uninstalled") return "available";
  if (entry?.state === "installed" || entry?.state === "failed")
    return entry.state;
  const installed = Array.isArray(settings.installed) ? settings.installed : [];
  return keys.some((key) => installed.includes(key))
    ? "installed"
    : "available";
}
export function compatibleSkillAgent(
  agent: WorkspaceAgent,
  skill: Pick<HubSkill, "mirrored">,
) {
  return (
    !skill.mirrored ||
    ["claude", "claude-code", "cursor", "codex"].includes(
      (agent.agentType || "").toLowerCase(),
    )
  );
}

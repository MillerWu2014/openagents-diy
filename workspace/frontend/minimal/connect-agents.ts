import type { LocalAgent } from "./api";
export interface AgentEntry {
  type: string;
  label: string;
  description: string;
  tags: string[];
  installed: boolean;
  loginCommand: string | null;
  installable: boolean;
  collaboration: boolean;
}
export interface AgentCatalog {
  entries: AgentEntry[];
  instances: (LocalAgent & { displayName?: string })[];
  defaultDirectory: string;
}
export interface AgentField {
  name: string;
  description?: string;
  password?: boolean;
  required?: boolean;
  requiredWithLogin?: boolean;
  default?: string;
  placeholder?: string;
  options?: string[];
}
export interface AgentDetail {
  type: string;
  label: string;
  fields: AgentField[];
  values: Record<string, string>;
  savedFields: string[];
  name: string;
  sharedConfiguration?: boolean;
  configured: boolean;
  enabled: boolean;
  authMode: "cli" | "key";
  loginCommand: string | null;
  loginHints: string[];
  directory: string;
  health: {
    installed: boolean;
    ready: boolean;
    compatible: boolean | null;
    authStatus: string | null;
    version: string | null;
    message: string;
  };
  cliHealth?: AgentDetail["health"] | null;
  credentials: {
    endpoint: string;
    probeable: "always" | "conditional" | "never";
    reason?: string;
  };
}
export type AgentFilter = "all" | "installed" | "connected";
export function filterAgents(
  catalog: AgentCatalog,
  query: string,
  filter: AgentFilter,
) {
  const search = query.trim().toLocaleLowerCase();
  return catalog.entries.filter(
    (entry) =>
      (!search ||
        [entry.type, entry.label, entry.description, ...entry.tags]
          .join(" ")
          .toLocaleLowerCase()
          .includes(search)) &&
      (filter !== "installed" || entry.installed) &&
      (filter !== "connected" ||
        catalog.instances.some((a) => a.type === entry.type && a.enabled)),
  );
}
export function initialAgentValues(detail: AgentDetail) {
  return Object.fromEntries(
    detail.fields
      .filter((field) => !field.password)
      .map((field) => [
        field.name,
        detail.values[field.name] ?? field.default ?? "",
      ]),
  );
}
export function visibleAgentFields(detail: AgentDetail, mode: "cli" | "key") {
  return detail.fields.filter(
    (field) =>
      mode !== "cli" ||
      (!field.password &&
        !/BASE_URL$|_URL$|_HOST$|_API_BASE$|_API_FORMAT$/.test(field.name)),
  );
}
export function requiredAgentField(field: AgentField, mode: "cli" | "key") {
  return !!(mode === "cli" ? field.requiredWithLogin : field.required);
}

export interface AgentModel {
  id: string;
  label?: string;
}

export function agentModelOptions(models: AgentModel[], current: string) {
  const choices = new Map<string, string>();
  for (const { id, label } of models) {
    if (!id || choices.has(id)) continue;
    choices.set(id, label && label !== id ? `${label} (${id})` : id);
  }
  // Saved overrides can be absent from a provider's current catalog.
  if (current && !choices.has(current)) choices.set(current, current);
  return Array.from(choices, ([id, label]) => ({ id, label }));
}

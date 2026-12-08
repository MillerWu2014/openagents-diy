import { useEffect, useState, useRef } from "react";
import {
  Puzzle,
  Search,
  Download,
  Trash2,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useI18n } from "./i18n";
import { SKILL_CATEGORIES } from "./skill-catalog";
import {
  mergeSkillCatalog,
  skillInstallState,
  compatibleSkillAgent,
  type HubSkill,
} from "./skills";
import type { WorkspaceAgent, WorkspaceCustomSkill } from "../lib/types";
import type { Client, Preview } from "./model";
import { Empty } from "./components";
export function SkillsHub({
  client,
  skills,
  preview,
}: {
  client: Client;
  skills: WorkspaceCustomSkill[];
  preview: (value: Preview) => void;
}) {
  const { t, language } = useI18n();
  const generation = useRef(0);
  const [tab, setTab] = useState<"catalog" | "project">("catalog");
  const [catalog, setCatalog] = useState(() => mergeSkillCatalog([]));
  const [agents, setAgents] = useState<WorkspaceAgent[]>([]);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("all");
  const [selected, setSelected] = useState<HubSkill | null>(null);
  const [loading, setLoading] = useState(true),
    [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    let active = true;
    generation.current++;
    setLoading(true);
    setPending(null);
    setSelected(null);
    setError("");
    setNotice("");
    setCatalog(mergeSkillCatalog([]));
    setAgents([]);
    void Promise.allSettled([
      client.getRegistrySkills(),
      client.listAgents(),
    ]).then(([library, members]) => {
      if (!active) return;
      setFallback(library.status !== "fulfilled");
      if (library.status === "fulfilled")
        setCatalog(mergeSkillCatalog(library.value));
      if (members.status === "fulfilled") setAgents(members.value);
      else setError(t("无法读取智能体列表，请刷新后重试。"));
      setLoading(false);
    });
    const timer = setInterval(() => {
      void client
        .listAgents()
        .then((rows) => {
          if (active) setAgents(rows);
        })
        .catch(() => {});
    }, 5000);
    return () => {
      active = false;
      generation.current++;
      clearInterval(timer);
    };
  }, [client]);
  const action = async (
    agent: WorkspaceAgent,
    skill: HubSkill,
    remove: boolean,
  ) => {
    const current = generation.current;
    setPending(agent.agentName);
    setError("");
    setNotice("");
    try {
      if (remove) await client.uninstallSkill(agent.agentName, skill.installId);
      else
        await client.installSkill(
          agent.agentName,
          skill.installId,
          skill.versionId,
        );
      const rows = await client.listAgents();
      if (current !== generation.current) return;
      setAgents(rows);
      setNotice(
        remove
          ? t("已发送移除请求，等待智能体确认。")
          : t("已发送安装请求，等待智能体确认。"),
      );
    } catch (e) {
      if (current === generation.current)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current === generation.current) setPending(null);
    }
  };
  const description = (skill: HubSkill) =>
    language === "zh-CN"
      ? skill.descriptionZh || skill.description
      : skill.description;
  const rows = catalog.filter(
    (row) =>
      (category === "all" || row.category === category) &&
      [row.name, row.description, row.descriptionZh, row.author, ...row.tags]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const categories = [...new Set(catalog.map((row) => row.category))];
  const states = {
    available: "安装技能",
    installing: "安装中",
    installed: "已安装",
    failed: "安装失败",
  };
  const categoryTitle = (key: string) => t(SKILL_CATEGORIES[key] || key);
  return (
    <div className="skill-hub">
      <div
        className="connect-filters"
        role="tablist"
        aria-label={t("技能来源")}
      >
        <button
          role="tab"
          aria-selected={tab === "catalog"}
          className={tab === "catalog" ? "active" : ""}
          onClick={() => {
            setTab("catalog");
            setSelected(null);
          }}
        >
          {t("技能目录")} · {catalog.length}
        </button>
        <button
          role="tab"
          aria-selected={tab === "project"}
          className={tab === "project" ? "active" : ""}
          onClick={() => {
            setTab("project");
            setSelected(null);
          }}
        >
          {t("项目技能")} · {skills.length}
        </button>
      </div>
      {error && (
        <div className="connect-error" role="alert">
          {t(error)}
        </div>
      )}
      {notice && (
        <div className="connect-feedback" role="status">
          {t(notice)}
        </div>
      )}
      {tab === "catalog" && (
        <>
          <div className="skill-hub-filters">
            <label className="search-field">
              <Search size={16} />
              <input
                aria-label={t("搜索技能")}
                placeholder={t("搜索技能、用途或作者…")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              aria-label={t("技能分类")}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="all">{t("全部分类")}</option>
              {categories.map((key) => (
                <option value={key} key={key}>
                  {categoryTitle(key)}
                </option>
              ))}
            </select>
          </div>
          {loading && (
            <p className="muted">
              <Loader2 size={14} className="spin" /> {t("正在读取技能库…")}
            </p>
          )}
          {fallback && (
            <p className="muted">
              {t("技能库暂不可用，正在显示旧版内置目录。")}
            </p>
          )}
          {selected && (
            <section className="skill-install-panel">
              <div className="field-heading">
                <h3>{selected.name}</h3>
                <button
                  className="subtle-button"
                  onClick={() => setSelected(null)}
                >
                  {t("关闭")}
                </button>
              </div>
              <p>{description(selected)}</p>
              {selected.sourceRepo && (
                <p className="muted">
                  {t("来源")}:{" "}
                  <code>
                    {selected.sourceRepo}/{selected.sourcePath}
                  </code>
                </p>
              )}
              <div className="field-heading">
                <h4>{t("安装到智能体")}</h4>
                <button
                  className="subtle-button"
                  onClick={() => {
                    void client
                      .listAgents()
                      .then(setAgents)
                      .catch((e) => setError(String(e)));
                  }}
                >
                  <RefreshCw size={14} />
                  {t("刷新状态")}
                </button>
              </div>
              <p className="muted">
                {t("由在线智能体安装技能，安装结果以智能体回报为准。")}
              </p>
              {!agents.filter(
                (a) =>
                  a.status === "online" && compatibleSkillAgent(a, selected),
              ).length && (
                <p>
                  {t(
                    "暂无可安装此技能的在线智能体，请先连接智能体并启动 Connector。",
                  )}
                </p>
              )}
              {agents
                .filter(
                  (a) =>
                    a.status === "online" && compatibleSkillAgent(a, selected),
                )
                .map((agent) => {
                  const state = skillInstallState(agent, selected),
                    installed = state === "installed";
                  return (
                    <div className="setting-row" key={agent.agentName}>
                      <div>
                        <strong>{agent.displayName || agent.agentName}</strong>
                        <small>{t(states[state])}</small>
                      </div>
                      <button
                        className="secondary-button"
                        disabled={!!pending || state === "installing"}
                        onClick={() => void action(agent, selected, installed)}
                      >
                        {pending === agent.agentName ||
                        state === "installing" ? (
                          <Loader2 size={14} className="spin" />
                        ) : installed ? (
                          <Trash2 size={14} />
                        ) : (
                          <Download size={14} />
                        )}{" "}
                        {t(
                          installed
                            ? "移除技能"
                            : state === "failed"
                              ? "重试安装"
                              : states[state],
                        )}
                      </button>
                    </div>
                  );
                })}
            </section>
          )}
          <div className="skills-grid">
            {rows.map((skill) => (
              <article className="skill-card" key={skill.id}>
                <div className="skill-top">
                  <div className="skill-icon">
                    <Puzzle size={19} />
                  </div>
                  <span className="context-badge">
                    {categoryTitle(skill.category)}
                  </span>
                </div>
                <h3>{skill.name}</h3>
                <p>{description(skill)}</p>
                <small className="muted">{skill.author}</small>
                <div className="catalog-tags">
                  {skill.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
                <button
                  className="subtle-button"
                  onClick={() => {
                    setSelected(skill);
                    setError("");
                    setNotice("");
                    document
                      .querySelector(".workspace-page")
                      ?.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  <Download size={14} />
                  {t("安装到智能体")}
                </button>
              </article>
            ))}
          </div>
          {!rows.length && (
            <Empty
              icon={<Search />}
              title={t("没有匹配的技能")}
              description={t("尝试其他关键词或分类。")}
            />
          )}
        </>
      )}
      {tab === "project" && (
        <div className="skills-grid">
          {skills.map((skill) => (
            <article className="skill-card" key={skill.id}>
              <div className="skill-top">
                <div className="skill-icon">
                  <Puzzle size={19} />
                </div>
                <span className="context-badge">{t("本地技能")}</span>
              </div>
              <h3>{skill.name}</h3>
              <p>{skill.description || t("项目自定义技能")}</p>
              <button
                className="subtle-button"
                onClick={() => {
                  setSelected({
                    id: skill.id,
                    installId: skill.id,
                    name: skill.name,
                    description: skill.description || "",
                    category: "custom",
                    tags: [],
                    author: "",
                    mirrored: true,
                  });
                  setTab("catalog");
                }}
              >
                <Download size={14} />
                {t("安装到智能体")}
              </button>
              <button
                className="subtle-button"
                onClick={() => {
                  void client
                    .fetchFile(skill.fileId)
                    .then(async (response) => {
                      if (!response.ok) throw new Error(t("无法读取技能文件"));
                      if (skill.packageType === "zip") {
                        setNotice(t("ZIP 技能包请安装到智能体后使用。"));
                        return;
                      }
                      preview({
                        name: skill.name,
                        text: await response.text(),
                        source: t("项目技能"),
                      });
                    })
                    .catch((e) => setError(String(e)));
                }}
              >
                <FileText size={14} />
                {t("查看规范")}
              </button>
            </article>
          ))}
          {!skills.length && (
            <Empty
              icon={<Puzzle />}
              title={t("给智能体一份工作方法")}
              description={t("挂载 Markdown 或 ZIP 格式的本地技能。")}
            />
          )}
        </div>
      )}
    </div>
  );
}

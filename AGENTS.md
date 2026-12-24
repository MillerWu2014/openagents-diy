# AgentTeams 项目结构与开发导航

更新于 2026-12-17。本文按当前工作区整理，列出主要源码、配置、文档和测试入口。依赖目录、构建产物、缓存和逐个适配器文件从略。仓库开发约束见 [AGENTS.md](AGENTS.md)。

AgentTeams 是本地优先的桌面协作工作台。产品方向是让多个人和多个 Agent 围绕项目共同工作。第一阶段先验证一个人与多个本机 Agent 的组队、点名、进度和手动交接。计划中的能力见[产品总纲](docs/agentteams-product-vision.md)和[第一阶段设计与开发计划](docs/agentteams-phase-1-local.md)。

## 1. 仓库地图

```text
.
├── AGENTS.md                      项目结构、调用链和开发入口（本文）
├── README.md                      产品简介、启动方式与数据目录
├── BUILDING.md                    环境准备、构建、打包和验收
├── SECURITY.md / LICENSE           安全说明与许可
├── docs/                          当前产品规划与界面、架构参考
├── design/                        各场景的设计素材
├── workspace/
│   ├── frontend/                  当前桌面端，React + Vite + Tauri v2
│   ├── backend/                   本机项目 API，FastAPI + SQLAlchemy
│   ├── docs/                      工作区专题与历史设计文档
│   ├── deploy/、operations/、scripts/  保留的部署、运维与迁移工具
│   └── Makefile、docker-compose*.yml、nginx.conf  工作区环境配置
├── packages/agent-connector/      Node.js 本机 Agent 接入与执行
├── registry/                      Agent 注册表源文件和图标
├── cloud_providers/               云端服务商配置源文件
├── scripts/                       注册表同步、安装脚本及相关测试
├── tests/                         Connector CLI 和启动器端到端测试
├── pyproject.toml                 Python Ruff 检查和格式配置
├── .github/                       CI、桌面构建与问题模板
└── .githooks/、.pre-commit-config.yaml   提交检查
```

日常桌面开发集中在 `workspace/frontend`、`workspace/backend` 和 `packages/agent-connector`。桌面启动无需 Docker 或托管服务。

## 2. 启动与运行关系

```text
Tauri 原生进程  src-tauri/src/main.rs → lib.rs
  ├─ 桌面窗口 → desktop/index.html → main.tsx → app.tsx → minimal/App.tsx
  ├─ 检查并按需启动本机 API → Python / Uvicorn → app.main:app
  └─ 原生桥 → Node.js / src/desktop-bridge.cjs → Connector 与本机 CLI

React 界面 ── 项目 API 客户端 ──→ 本机项目 API ←── workspace-client.js ── Connector
React 界面 ── Tauri 命令 ──────→ 原生文件操作、设备状态与 Connector 管理
本机项目 API ─────────────────→ SQLite、项目附件与产物
```

本机只运行一个项目 API，地址为 `http://127.0.0.1:18765`，多个本地项目共用该服务。Vite 开发端口 `1420` 仅提供前端。局域网加入会话和设备配对分别授权。项目数据保存在本机，调用第三方 CLI 或云端模型时仍需考虑资料发送范围。

## 3. 桌面端

[前端开发说明](workspace/frontend/README.md) · [命令配置](workspace/frontend/package.json) · [应用入口](workspace/frontend/minimal/App.tsx)

| 相对 workspace/frontend/ 的路径 | 职责 |
|---|---|
| desktop/ | HTML、React 挂载、国际化 Provider、全局样式，app.tsx 转出当前 App |
| minimal/App.tsx | 项目切换、会话状态、消息加载与发送、工作区及弹层编排 |
| minimal/ConnectAgents.tsx、connect-agents.ts、connection-test.ts | 连接目录、项目实例、安装、授权和连接测试 |
| minimal/mentions.ts、MessageAssignment.tsx、ChatMessageActions.tsx | 点名解析、消息指派、引用及重新请求 |
| minimal/conversation.ts、execution.ts、ExecutionTrail.tsx | 消息合并、等待状态、执行轨迹与回复展示 |
| minimal/ArtifactPanel.tsx、artifacts.ts、document-links.ts | 产物预览、会话附件与文档引用 |
| minimal/ChangePanel.tsx、changes.ts | 本轮、会话相关文件和工作区的 Git 差异，使用 diff2html 展示 |
| minimal/Views.tsx、Modals.tsx、SkillsHub.tsx | 文件和定时任务视图、项目与设置弹窗、技能管理 |
| minimal/api.ts、model.ts、runtime.ts | 本地请求与原生桥、界面类型、运行环境相关逻辑 |
| minimal/styles.css、i18n.tsx、translations.ts | 界面样式与中英文文案 |
| lib/api.ts、lib/types.ts | 共享项目 API 客户端、消息和成员等类型 |
| src-tauri/src/lib.rs、file_actions.rs | 原生窗口与进程管理、Connector 调用、系统文件操作 |
| src-tauri/tauri.conf.json、capabilities/、Cargo.toml | 应用配置、原生权限与 Rust 依赖 |
| public/、vite.config.ts、tsconfig.desktop.json、vitest.config.ts | 静态资源、构建、类型检查与测试配置 |

## 4. 项目 API 与数据层

[FastAPI 入口](workspace/backend/app/main.py) · [数据模型](workspace/backend/app/models.py) · [事件路由](workspace/backend/app/routers/events.py)

| 相对 workspace/backend/ 的路径 | 职责 |
|---|---|
| app/main.py、config.py、database.py | 应用装配、运行配置和数据库连接 |
| app/models.py、storage.py、migration_support/ | 持久化模型、文件存储和迁移支持 |
| app/routers/local_project.py、workspaces.py、devices.py | 本地项目、成员和设备相关接口 |
| app/routers/events.py、app/mods/workspace_mod.py | 接收事件，处理消息、目标选择与工作区协作规则 |
| app/services/routing_context.py、completion_routing.py、review_handoff.py、thread_collaboration.py | 路由上下文、完成后交接、复核和会话协作设置 |
| app/routers/cloud_agents.py、files.py、routines.py | 云端智能体、附件与产物、定时任务 |
| app/access.py、request_auth.py、lan_guard.py | 访问控制、请求身份和局域网边界 |
| alembic.ini、alembic/versions/ | 数据库迁移配置与历史版本，保留所有已有迁移 |
| openagents/、api/、scripts/、docs/ | 后端随附模块、其他入口、维护脚本与专题资料 |
| tests/、pytest.ini、requirements.txt | 后端测试、pytest 配置与 Python 依赖 |

后端保留的路由或服务不一定已在桌面端启用。判断功能现状时同时核对路由注册、配置开关、客户端调用和用户入口。

## 5. 本机 Agent Connector 与注册表

[桌面桥](packages/agent-connector/src/desktop-bridge.cjs) · [适配器基类](packages/agent-connector/src/adapters/base.js) · [同步脚本](scripts/sync-registry.js)

| 相对 packages/agent-connector/ 的路径 | 职责 |
|---|---|
| bin/agent-connector.js、src/cli.js | 命令行入口 |
| src/desktop-bridge.cjs、desktop-credentials.cjs、desktop-models.cjs | Tauri 调用入口、凭证与模型配置 |
| src/desktop-changes.cjs | 调用 Git 生成发送前快照和统一差异，使用独立临时索引 |
| src/daemon.js、workspace-client.js | 后台运行、项目 API 通信、消息与状态同步 |
| src/adapters/ | 各 CLI 适配器及通用队列、状态与停止控制 |
| src/adapters/thread-history.js、session-history.js | 共享历史窗口、原生会话增量注入、回复去重和游标持久化 |
| src/installer.js、agent-login.js、probe.js | 安装、登录和环境探测 |
| src/skill-catalog.js、skill-installer.js | 技能目录与安装 |
| src/config.js、paths.js、storage-home.cjs | 配置读取与本机存储路径 |
| test/、docs/ | Node.js 测试和接入说明 |

原生 CLI 恢复已有会话时，适配器在构建每次请求时通过 `_sessionPrompt` 选择增量历史。首次运行、游标缺失、原生会话变化或恢复失败时使用完整的近期窗口。成功回复走 `_sendSessionResponse`，游标只推进到本轮触发消息。执行期间新增的消息留到下一轮，已确认的自身回复通过 `in_reply_to` 去重。该游标与事件轮询进度相互独立。

修改元数据时从仓库根目录的源文件开始。新增可执行的智能体还要核对适配器实现及其测试。

```text
registry/*.json ────────────┬─→ packages/agent-connector/registry.json
                            └─→ workspace/backend/registry/
cloud_providers/*.json ───────→ workspace/backend/cloud_providers/
```

运行 `node scripts/sync-registry.js` 同步副本，使用 `node scripts/sync-registry.js --check` 只读检查。图标规则见同步脚本。

## 6. 常见改动从哪里开始

| 工作 | 建议追踪顺序 |
|---|---|
| 项目与会话 | App.tsx → lib/api.ts → local_project.py、workspaces.py → models.py |
| 点名与交接 | mentions.ts / MessageAssignment.tsx → App.tsx → events.py → workspace_mod.py → services/ |
| 进度或停止异常 | execution.ts / conversation.ts → 事件元数据 → workspace-client.js → adapters/base.js 和具体适配器 |
| CLI 安装与登录 | ConnectAgents.tsx → minimal/api.ts → lib.rs → desktop-bridge.cjs → 安装或认证模块 |
| 文件打不开 | document-links.ts / ArtifactPanel.tsx → 判断本地目录或项目存储 → file_actions.rs 或 routers/files.py |
| 桌面启动与打包 | BUILDING.md → package.json → src-tauri/tauri.conf.json、lib.rs → .github/workflows/desktop-build.yml |

## 7. 本机数据与开发边界

默认数据根目录为 `~/.teams/`，与仓库源代码分开。实际路径可能通过环境变量覆盖。

| 路径 | 内容 |
|---|---|
| local-workspace.sqlite | 本机项目、会话和消息数据库 |
| desktop-local/ | 桌面 Connector 配置和凭证 |
| files/ | 项目附件与产物 |
| preferences.json | 原生偏好设置 |
| cache/ | 运行缓存等临时内容 |

项目绑定目录与项目附件存储各自独立。测试使用临时目录和隔离数据库。保留 Session、Channel 存储模型和云端 Agent 的 API Key 页签。本地分支不接入官方站点的遥测、更新、下载、文档或登录跳转。未经明确要求不提交。

## 8. 开发与验证

从仓库根目录执行。依赖安装、解释器路径及发布构建详见[打包指南](BUILDING.md)。

```sh
# 原生桌面端或仅预览界面，二选一
npm --prefix workspace/frontend run desktop
npm --prefix workspace/frontend run dev

# 前端
npm --prefix workspace/frontend run typecheck:desktop
npm --prefix workspace/frontend test -- minimal

# Connector 原生会话、共享历史、状态与停止控制
node --test packages/agent-connector/test/thread-history.test.js packages/agent-connector/test/session-history.test.js
node --test packages/agent-connector/test/stop-control.test.js packages/agent-connector/test/presence-handoff.test.js

# 后端协作专项，在已安装后端依赖的 Python 环境中运行
(cd workspace/backend && DATABASE_URL=sqlite:// OPENAGENTS_DATABASE_PATH=:memory: python -m pytest -q tests/test_routing_choice.py tests/test_review_handoff.py tests/test_completion_routing.py tests/test_thread_agent_settings.py)
```

后端事件模型和管道位于 `workspace/backend/openagents/core/`，对应测试在 `workspace/backend/tests/test_onm_*.py`。CI 定义在 `.github/workflows/`，分别检查桌面构建、Connector、Python 测试、工作流和提交信息。

## 9. 文档索引

- [产品定位与演进方向](docs/agentteams-product-vision.md) — 长期目标、成员关系和协作边界。
- [第一阶段产品设计与开发计划](docs/agentteams-phase-1-local.md) — 当前功能差距、开发批次与验收用例。
- [早期产品范围](docs/agentteams-product-focus.md) — 单人委托、复核与验收的讨论记录。
- [设计规范](docs/openagents_minimal_design_system.md)与[架构参考](docs/openagents_minimal_tauri_v2.md) — 设计参考，实际工程入口以上述源码为准。
- [设计素材](design/) — 自由对话、项目、成员设备、云端 Key、文件、技能、定时任务与设置等场景。

目录、启动链或模块职责发生变化时同步更新本文。产品范围和排期继续维护在 docs/ 下的对应文档中。

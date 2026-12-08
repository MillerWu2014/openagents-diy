# AgentTeams 本地桌面工作台

当前桌面入口采用 Tauri v2、Vite、React、TypeScript 和 Tailwind CSS。设计依据在仓库根目录的 `design/`。旧 Electron Launcher、Next 页面和双层导航已移除。

## 本机运行

完整安装与打包步骤以仓库根目录的 [BUILDING.md](../../BUILDING.md) 为准。

需要 Node.js 22.12+（或兼容的 Node.js 24）、Rust，以及安装了 `workspace/backend/requirements.txt` 的 Python 3。macOS 需要 Xcode Command Line Tools。

```sh
npm --prefix packages/agent-connector ci --ignore-scripts
npm --prefix workspace/frontend ci
npm --prefix workspace/frontend run desktop
```

桌面壳启动本机 FastAPI（18765），通过原生桥管理 Connector。系统 Python/Node 不在可检测路径时，可设置 `OPENAGENTS_PYTHON` / `OPENAGENTS_NODE` 为可执行文件绝对路径。当前打包包含后端与 Connector 源码及 Connector 依赖，Python/Node 解释器依赖本机安装，尚未制作为自带解释器的独立发行包。

```sh
npm --prefix workspace/frontend run typecheck:desktop
npm --prefix workspace/frontend test
npm --prefix workspace/frontend run desktop:build -- --debug --no-sign
```

`npm run dev` 仅运行浏览器预览；目录选择、本地文件浏览、Connector 和系统偏好需要 Tauri 原生窗口。

## 数据与权限

- 项目数据库统一放在 `~/.teams/local-workspace.sqlite`。首次启动通过 SQLite backup API 从旧位置迁入，保留 channel、会话与消息 ID（含 WAL 已提交数据）；旧库保留备份。可通过 `OPENAGENTS_DATABASE_PATH` 显式指定数据库。
- 自由对话默认 CLI 工作目录为 `~/.teams`。转项目仅更新当前项目名称和目录，保留原 channel 与消息 ID。
- 新桌面 Connector 配置放在 `~/.teams/desktop-local`，避免自动启动旧配置中属于其他项目或远程服务的智能体。可用 `OPENAGENTS_DESKTOP_CONFIG` 覆盖该路径。
- Connector 在首次启动时将 `~/.openagents` 合并迁入 `~/.teams`：不覆盖已有文件，保留凭据权限，跳过 PID/命令文件，并修正配置与运行器中的旧路径。旧 Connector 运行时会拒绝迁移；旧目录保留备份，后续默认读写均使用 `.teams`。
- 附件存储为 `~/.teams/files`，首次迁入旧的 `/tmp/openagents_files`；偏好设置为 `~/.teams/preferences.json`，授权终端脚本为 `~/.teams/cache/cli-login`。项目绑定目录和厂商自有目录（如 `.codex`、`.claude`）不改动。显式环境变量路径覆盖仍有效。
- 本地项目目录是磁盘文件视图；“附件与产物”沿用后端文件存储；回收站只管理后端存储中的文件。本地目录浏览不执行删除。
- 项目会话邀请只颁发成员凭证；远程设备使用独立、一次性的配对码及设备凭证。项目主机令牌不能从局域网作为设备凭证使用。
- API、Connector、CLI 安装/授权和在线状态分别检测。只清理本应用启动的后台进程。
- 云端 Key 由现有本地后端保存，前端不写入 localStorage；此版本沿用后端原有存储方式，没有新增静态加密保证。

## Connect Agents

“智能体与设备 → 本机智能体”现复用旧版 Connect Agents 的接入契约，由 Connector 注册表和实际适配器动态生成目录，当前覆盖 27 种类型。支持名称／厂商搜索、已安装／已接入筛选、运行环境安装、CLI 终端授权、专用凭证字段、模型目录、连接测试，以及保存多个项目实例。

CLI 授权与 API Key 配置独立。切换到 CLI 授权会移除该实例的 Key／端点；重新启用 Key 模式实例会保留它的接入方式。密码字段留空保留原值，需明确点击“清除此已保存凭证”才清除。字段沿用旧版 Connect Agents 的规则（包括 CodeArts AK/SK、CodeBuddy 地区和厂商平台端点校验），前端不读取已保存的明文密码。

安装和登录只在用户点击后执行；未替用户预装或授权任何第三方智能体。安装支持范围依赖当前操作系统。不能读取模型目录的 CLI 可手动填写模型 ID；静态检测通过与真实调用通过分别说明。Hermes 共用本机 CLI 原生配置，界面会提示其影响范围。

## 代码入口

- `minimal/App.tsx`：统一外壳与会话状态；`Views.tsx` 和 `Modals.tsx` 分别承载工具视图与浮层。
- `minimal/ConnectAgents.tsx`：目录、实例管理、安装授权与动态配置表单。
- `minimal/api.ts`：本机 API、项目独立客户端、Tauri 桥、局域网邀请解析。
- `minimal/Markdown.tsx`：Markdown、KaTeX 与按需 Shiki 高亮。
- `src-tauri/src/lib.rs`：原生窗口、托盘、服务生命周期、目录读取和偏好。
- `../../packages/agent-connector/src/desktop-bridge.cjs`：仅限本机桌面使用的 Connector 桥。

Alembic 迁移和后端 channel 存储模型保持保留。

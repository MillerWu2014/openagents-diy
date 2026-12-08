# AgentTeams

本地桌面工作台，采用 **Tauri v2 + Vite + React + TypeScript + Tailwind CSS**。项目 API 运行于本机 `http://127.0.0.1:18765`，支持 English 和简体中文。

## 开发与构建

完整步骤见 [打包指南](BUILDING.md)，包含环境准备、调试／release 构建、DMG、解释器路径和验收清单。

需要 Node.js 22、Rust/Tauri 构建工具，以及安装了后端依赖的 Python 3。

```bash
npm --prefix packages/agent-connector ci --ignore-scripts
python3 -m pip install -r workspace/backend/requirements.txt
npm --prefix workspace/frontend ci
npm --prefix workspace/frontend run desktop
```

桌面应用自动启动本机 API。仅预览界面时运行 `npm --prefix workspace/frontend run dev`。

```bash
# 未签名的 macOS 调试应用
npm --prefix workspace/frontend run desktop:build -- --debug --no-sign
```

构建结果位于 `workspace/frontend/src-tauri/target/debug/bundle/macos/AgentTeams.app`。当前构建依赖本机 Python 与 Node；详细说明见 [桌面开发说明](workspace/frontend/README.md)。

## 仓库结构

| 目录 | 用途 |
| --- | --- |
| `workspace/frontend/minimal` | 当前 React 界面与交互 |
| `workspace/frontend/desktop` | Vite 入口 |
| `workspace/frontend/src-tauri` | 原生窗口、托盘与本地进程管理 |
| `workspace/frontend/lib` | 共用 API 客户端、数据类型与兼容逻辑 |
| `workspace/backend` | 项目 API、存储、Alembic 迁移与测试 |
| `packages/agent-connector` | 本机 CLI 适配器、凭据配置和技能安装 |
| `registry`、`cloud_providers` | 智能体与云端服务注册表源文件 |
| `scripts` | 注册表同步及 SDK 维护工具 |
| `sdk`、`tests`、`docs` | 保留的 Python SDK、兼容测试与文档 |
| `design` | 界面设计参考 |

旧 Electron 应用已移除。依赖安装目录、编译缓存和安装包不进入版本控制。

## 数据

默认使用 `~/.teams`：

- `desktop-local/`：桌面 Connector 配置和凭据。
- `local-workspace.sqlite`：项目、会话与消息。
- `files/`：附件和产物。
- `preferences.json`：原生偏好设置。
- 运行环境及会话缓存也位于该目录下。

首次启动会迁入旧数据，不覆盖 `.teams` 已有文件；旧目录保留作备份。绑定的项目目录与第三方 CLI 自有配置目录保持原位。自定义环境变量路径仍有效。

## 检查

```bash
npm --prefix workspace/frontend run typecheck:desktop
npm --prefix workspace/frontend test
npm --prefix packages/agent-connector test
node scripts/sync-registry.js --check
cargo test --manifest-path workspace/frontend/src-tauri/Cargo.toml --lib
```

桌面后端回归：运行 `make -C workspace test-backend`；完整历史套件为 `make -C workspace test-backend-full`。这些命令使用测试数据库，不使用桌面项目数据库。历史套件含已移除功能的失败用例，当前 CI 默认范围及产物下载方式见 [打包指南的 GitHub Actions 说明](BUILDING.md#9-github-actions)。

## 许可

原始项目许可及归属信息保留，见 [LICENSE](LICENSE) 和各包的许可文件。

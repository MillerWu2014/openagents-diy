# AgentTeams 打包指南

本文所有命令均在仓库根目录执行。当前已验证的平台是 macOS；指南放在根目录，不依赖旧的 `docs/` 目录。

## 1. 当前安装包的范围

AgentTeams 使用 Tauri v2 打包，包含 React 界面、原生可执行文件、Python 后端源码、Connector 源码及其 npm 依赖。

**当前包仍需要目标电脑安装 Python、Node.js，以及后端 Python 依赖。** 它尚未内置 Python/Node 解释器，不能作为无需准备环境的独立安装包分发。第三方智能体 CLI 也需要分别安装和授权。

当前配置默认只生成 `AgentTeams.app`。`.dmg` 需要在命令中额外指定；当前流程没有配置 Developer ID 签名和 Apple 公证。

## 2. 准备构建环境

需要：

- macOS 与 Xcode Command Line Tools。
- Node.js 22.12+，或兼容的 Node.js 24。
- Rust 工具链，包含 `cargo`。
- Python 3，以及可安装后端依赖的环境。

本机已验证的组合是 Node.js **24.12.0**、Rust **1.98.1**、Python **3.13.9**。这组版本是验证记录，不代表全部工具的最低版本要求。

检查工具：

```sh
xcode-select -p
node --version
npm --version
rustc --version
cargo --version
python3 --version
```

如果未安装 Xcode Command Line Tools，可运行 `xcode-select --install` 完成系统安装。

首次准备依赖：

```sh
npm --prefix packages/agent-connector ci --ignore-scripts
npm --prefix workspace/frontend ci
python3 -m pip install -r workspace/backend/requirements.txt
```

Python 可以使用现有的 Miniconda 环境或虚拟环境。确认应用将使用的解释器能导入后端依赖：

```sh
python3 -c "import fastapi, uvicorn, sqlalchemy; print('Backend dependencies OK')"
```

如果使用仓库内的虚拟环境：

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r workspace/backend/requirements.txt
```

`.venv` 不会被应用自动发现，需要按第 6 节显式指定解释器。使用 `npm ci` 保留锁文件约束；不要删除 npm 或 Cargo 锁文件来绕过依赖错误。首次 Rust 构建需要下载依赖，清理编译缓存后构建也会更慢。

## 3. 打包前检查

```sh
npm --prefix workspace/frontend run typecheck:desktop
npm --prefix workspace/frontend test
node scripts/sync-registry.js --check
```

修改过原生代码或 Connector 时，再执行：

```sh
cargo test --manifest-path workspace/frontend/src-tauri/Cargo.toml --lib
npm --prefix packages/agent-connector test
```

Connector 测试会启动本机临时 HTTP 服务，需要环境允许监听本地端口。

## 4. 选择构建方式

### 本机调试包

```sh
npm --prefix workspace/frontend run desktop:build -- --debug --no-sign
```

产物：

```text
workspace/frontend/src-tauri/target/debug/bundle/macos/AgentTeams.app
```

也可使用 `make -C workspace build`，它执行同一条调试构建命令。

调试包适合本机验证：当编译时的工作区路径仍存在时，它会优先读取工作区中的后端和 Connector 源码。

### 优化后的应用包

```sh
npm --prefix workspace/frontend run desktop:build -- --no-sign
```

产物：

```text
workspace/frontend/src-tauri/target/release/bundle/macos/AgentTeams.app
```

不传 `--debug` 时，Tauri 使用 release 构建。该包使用应用内的后端与 Connector 资源，适合测试实际分发行为；目标电脑仍需满足第 1 节的运行环境要求。

### 同时生成应用和 DMG

```sh
npm --prefix workspace/frontend run desktop:build -- --no-sign --bundles app,dmg
```

产物目录：

```text
workspace/frontend/src-tauri/target/release/bundle/macos/AgentTeams.app
workspace/frontend/src-tauri/target/release/bundle/dmg/*.dmg
```

`.dmg` 是安装介质，不会额外打入 Python、Node 或智能体 CLI。此命令的参数已与当前 Tauri CLI 核对；此前完成的本机构建验证为 `.app`，DMG 生成尚未单独验收。

上述命令默认构建当前电脑架构。本机已验收的是 macOS arm64。GitHub Actions 另构建 macOS Intel、Windows x64 和 Linux x64 的安装包，从该次运行的 Artifacts 下载。通用二进制仍未构建。

## 5. 安装与启动

先完全退出旧的 AgentTeams/OpenAgents 及旧 Connector，再把 `.app` 复制到 `/Applications`，或使用 DMG 中的应用进行安装。

未签名包可能被 macOS 阻止启动。可在访达中使用系统提供的打开方式，或在“系统设置 → 隐私与安全性”中处理提示。给其他用户正式分发前，需要另外完成 Developer ID 签名、公证和目标环境验收；当前仓库没有配置这套发行流程。

启动后检查：

1. 窗口名称为 AgentTeams，LOGO、托盘和中英文切换正常。
2. 设置页显示本地 API `127.0.0.1:18765` 可用。
3. Connector 状态独立显示；需要运行本机智能体时再启动它。
4. 既有项目、会话、文件及智能体配置正常读取。
5. 如需局域网协作，验证生成的 `agentteams://join?...` 邀请链接，以及独立的远程设备配对流程。

默认数据目录为 `~/.teams`。首次启动会迁入旧数据，旧目录保留作备份。更新或清理仓库时无需删除 `~/.teams`。

## 6. 显式指定 Python / Node

应用会检查 `~/.teams/nodejs`、Miniconda/Anaconda、Homebrew 等已配置的候选目录，最后尝试系统 PATH。可用以下环境变量指定可执行文件的绝对路径：

| 变量 | 用途 |
| --- | --- |
| `OPENAGENTS_PYTHON` | 安装了后端依赖的 Python 解释器 |
| `OPENAGENTS_NODE` | Connector 使用的 Node 可执行文件 |

变量名保留旧前缀以兼容已有配置。它们不会改变应用显示名称。

例如，直接从终端运行 release 包的可执行文件：

```sh
OPENAGENTS_PYTHON="$PWD/.venv/bin/python" \
OPENAGENTS_NODE="$(command -v node)" \
./workspace/frontend/src-tauri/target/release/bundle/macos/AgentTeams.app/Contents/MacOS/agentteams-desktop
```

如果构建的是调试包，将上面路径中的 `release` 改为 `debug`。从访达启动时，不应假设它会读取终端里的环境变量；需要自定义解释器时，可先使用上述方式验证。

## 7. 常见问题

| 现象 | 检查方式 |
| --- | --- |
| 找不到 `cargo` 或 macOS SDK | 检查 Rust 与 Xcode Command Line Tools 是否安装完成 |
| 缺少 Connector 的 `node_modules` 资源 | 在仓库根目录重新运行 `npm --prefix packages/agent-connector ci --ignore-scripts` |
| 只有 `.app`，没有 `.dmg` | 默认 `bundle.targets` 是 `app`，使用第 4 节的 DMG 命令 |
| API 启动失败、缺少 Python 模块 | 检查实际使用的解释器，并用它安装 `workspace/backend/requirements.txt`；从终端启动查看输出 |
| 18765 已被占用或复用了旧 API | 先退出已运行的旧应用或自行启动的本地 API，再重新验证；不要同时运行两套实例 |
| 提示旧 Connector 仍在运行、无法迁移 | 先退出旧 Connector，避免迁移时继续写入旧配置 |
| 清理后首次构建很慢 | `src-tauri/target` 已清空，Rust 需要重新编译；属于预期行为 |

## 8. 配置与清理

主要配置：

- `workspace/frontend/package.json`：前端脚本与版本。
- `workspace/frontend/src-tauri/tauri.conf.json`：产品名、版本、图标、资源及打包目标。
- `workspace/frontend/src-tauri/Cargo.toml`：Rust 包版本与依赖；相应解析结果保留在 `Cargo.lock` 中。

当前版本为 **1.1.19**。调整版本时同步以上声明，避免 npm、Tauri 和 Rust 版本不一致。

`workspace/frontend/dist-desktop/`、`workspace/frontend/src-tauri/target/` 和 `src-tauri/gen/` 均为可重新生成的产物，已被 Git 忽略。需要保留安装包时，先复制到仓库外，再清理这些目录；保留源码、锁文件及用户数据。

## 9. GitHub Actions

推送到 `ui-refresh`、`main`、`master`、`v*` 标签，或提交 PR 后，按变更路径运行对应流程。标签推送不看路径过滤。

| 流程 | 默认检查与产物 |
| --- | --- |
| `AgentTeams Desktop` | 前端类型检查、测试和 Vite 构建；随后构建未签名安装包：macOS arm64 与 Intel 的 `.app` ZIP 和 `.dmg`，Windows x64 的 NSIS 安装程序和 `.msi`，Linux x64 的 `.deb`、`.rpm` 和 AppImage。每组附带 SHA256，保留 14 天 |
| `AgentTeams Connector` | Ubuntu、macOS、Windows 上的 Connector 测试及注册表同步检查 |
| `AgentTeams Backend` | Python 3.12、3.13 上的桌面后端回归，范围由 `workspace/backend/tests/desktop_suite.txt` 明确列出；上传测试报告 |
| `Workflow validation` | 校验 Actions YAML、表达式和 shell 命令 |
| `Check commit messages` | PR 提交信息检查 |

分支推送和 PR 的安装包从该次运行的 **Artifacts** 下载，保留 14 天。macOS 应用先经过 `ditto` 归档，以保留应用结构与可执行权限。推送 `v*` 标签时，四个平台的安装包会创建或更新同名 GitHub Release。流程不发布 npm 包；目标电脑依然需要 Python、Node 和后端依赖。

手动运行 `AgentTeams Desktop` 时，可以关闭 `build_packages`，只检查前端。手动运行 `AgentTeams Backend` 时，`suite=full` 会执行完整历史后端套件。

默认后端门禁覆盖当前桌面的项目绑定、局域网加入、消息补选 Agent、频道成员、文件、定时任务、技能及云端 Agent 配置。完整历史套件仍包含已移除的 Yumi、旧登录和云端站点场景，目前存在失败；它保留为显式手动诊断入口，不代表默认桌面回归已经覆盖所有历史功能。

在本机复现默认后端检查：

```sh
cd workspace/backend
DATABASE_URL=sqlite:// BACKGROUND_JOBS_ENABLED=false \
  python3 -m pytest @tests/desktop_suite.txt -q --tb=short
```

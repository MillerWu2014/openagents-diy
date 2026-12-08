# OpenAgents Minimal — Tauri v2 前端工程架构与目录规范

> 目标：用 **Tauri v2 + Vite + React / SolidJS + Tailwind CSS** 构建单一窗口外壳，彻底替代原 Electron「Launcher + WebContentsView」双壳层架构，实现小体量级安装包体积与极简交互体验。

---

## 1. 推荐工程目录结构

```text
openagents-desktop/
├── src-tauri/                      # Tauri v2 原生桌面壳 (Rust)
│   ├── capabilities/               # 最小权限声明 (dialog, shell, deep-link)
│   ├── binaries/                   # Sidecar 二进制 (fastapi-server, agent-connector)
│   ├── src/
│   │   ├── main.rs                 # 应用入口
│   │   ├── lib.rs                  # 托盘、单实例锁、openagents:// 协议监听
│   │   └── sidecar.rs              # 后台服务生命周期管理 (启动/健康检查/退出清理)
│   ├── tauri.conf.json             # 窗口尺寸 (1280x800)、CSP 与构建配置
│   └── Cargo.toml
│
├── src/                            # 单一 WebView 前端工程
│   ├── main.tsx                    # 挂载入口 (加载 DESIGN.md 对齐的 Tailwind 样式)
│   ├── App.tsx                     # 统一 AppShell (240px 左侧栏 + 主舞台 + 全局浮层)
│   │
│   ├── stores/                     # 轻量状态管理 (Zustand)
│   │   ├── useWorkspaceStore.ts    # 当前模式 (自由对话 vs 项目)、项目列表、会话列表
│   │   ├── useAgentStore.ts        # 本机 CLI 与云端 API Key 状态、Connector 心跳
│   │   └── useUIStore.ts           # 抽屉/弹窗状态 (新建项目/智能体抽屉/设置/产物栏)
│   │
│   ├── api/                        # 与 127.0.0.1:18765 及 Tauri IPC 通信
│   │   ├── client.ts               # 基础 fetch 封装 (REST)
│   │   ├── sse.ts                  # 流式对话 ReadableStream / EventSource 解析
│   │   └── tauriBridge.ts          # 封装原生目录选择、托盘偏好、开机自启
│   │
│   ├── components/                 # 对应 Stitch Component Kit 的原子组件
│   │   ├── ui/                     # Button, Chip, Toggle, InputField, Modal, Drawer
│   │   ├── Sidebar.tsx             # 统一左侧边栏 (切换器 + 会话 + 工作区 + 状态胶囊)
│   │   ├── ChatStage.tsx           # 对话主舞台 (消息流 + 工具调用轨迹 + 输入框)
│   │   ├── MentionPopover.tsx      # `@` 点名智能体浮层
│   │   ├── MarkdownRenderer.tsx    # markdown-it + KaTeX 公式 + Shiki 懒加载高亮
│   │   └── ArtifactDrawer.tsx      # 右侧按需滑出的文件/代码产物预览栏
│   │
│   └── views/                      # 对应极简设计的各个视图
│       ├── QuickChatView.tsx       # 非项目「自由对话」视图
│       ├── WorkspaceChatView.tsx   # 项目「会话」主工作台
│       ├── FilesView.tsx           # 工作区「文件」与回收站分栏视图
│       ├── RoutinesView.tsx        # 工作区「定时任务」视图
│       ├── SkillsView.tsx          # 工作区「技能中心」视图
│       └── modals/                 # NewProjectModal, AgentsDrawer, SettingsShareModal
│
├── tailwind.config.js              # 直接复用本项目的 Token 配置
├── vite.config.ts
└── package.json
```

---

## 2. 桌面端原生能力与 Tauri 插件分工

| 原 Electron 能力                                   | Tauri v2 对应方案                                 | 说明                                                                                                              |
|:-------------------------------------------------- |:------------------------------------------------- |:----------------------------------------------------------------------------------------------------------------- |
| 后台拉起 `FastAPI (18765)` 与 `agent-connector.js` | `tauri-plugin-shell` (Sidecar)                    | 在 `setup()` 阶段异步拉起并监听端口就绪；主窗口退出或收到 `RunEvent::Exit` 时强制 `kill()` 子进程，杜绝孤儿进程。 |
| 新建项目选择本地目录                               | `tauri-plugin-dialog`                             | 调用系统原生文件夹选择器 `open({ directory: true })`，返回绝对路径给后端绑定 CWD。                                |
| `openagents://join/...` 局域网邀请协议             | `tauri-plugin-deep-link` + `single-instance`      | 拦截自定义协议参数，直接唤醒当前窗口并弹出确认加入项目卡片。                                                      |
| 开机自启与关闭最小化到托盘                         | `tauri-plugin-autostart` + 内置 `TrayIconBuilder` | 对应「设置与局域网协作」弹窗内的两个开关，状态持久化到本地配置文件。                                              |

---

## 3. 前端轻量化与性能优化原则

1. **零多余路由栈**：不引入重型多页路由，仅通过 `useWorkspaceStore` 中的 `activeContext`（`'quick-chat' | { projectId }`）与 `activeTab`（`'chat' | 'files' | 'routines' | 'skills'`）切换主舞台，切换延迟 < 16ms。
2. **流式吐字与公式渲染**：
   - 使用原生 `fetch` + `TextDecoderStream` 消费 `18765` SSE 流，按帧节流（`requestAnimationFrame`）更新当前气泡文本，避免高频重排。
   - **KaTeX**（非 MathJax）同步解析行内 `\(...\)` 与块级 `\[...\]` 公式，保证学术/推导场景下不闪烁。
   - **Shiki** 代码高亮按需异步加载语言包，仅在代码块或右侧产物抽屉渲染时触发。
3. **单色主题系统**：直接复用 `tailwind.config.js` 里的 `light-*` / `dark-*` 语义 Token，深浅色切换只需切换根节点 `class="dark"`，无需 CSS-in-JS 运行时开销。

---

## 4. 从现有 Electron 仓库迁移的 4 个步骤

1. **保留后端不动**：`workspace/backend` (FastAPI + SQLite) 与 `agent-connector.js` 打包为 Tauri Sidecar 或由 Rust 托管启动，接口契约（`127.0.0.1:18765`）100% 复用。
2. **搭建 Tauri v2 单窗口壳**：移除 `packages/launcher` 里的 `WebContentsView` 与顶部 `ModeSwitch`，只保留单 WebView 窗口。
3. **按 Stitch 画布逐页拼装**：先完成 `AppShell`（`Sidebar` + `ChatStage` + `QuickChatView`），再挂载 `NewProjectModal`、`AgentsDrawer`（本机/云端双 Tab）与 `SettingsShareModal`。
4. **联调原生插件**：接入目录选择、托盘常驻、深浅色随系统同步及 `openagents://` 局域网配对测试。

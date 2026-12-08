# AgentTeams 工作台

当前桌面实现位于 `frontend/`，使用 Tauri v2、Vite、React 和 Tailwind CSS；`backend/` 提供本机项目 API。

- [应用打包指南](../BUILDING.md)
- [桌面开发与数据说明](frontend/README.md)
- [仓库入口与常用检查](../README.md)
- `backend/alembic/`：保留的数据库迁移。
- `backend/tests/`：API 与权限回归测试。
- `docs/`、`operations/`：保留的后端运维资料与测试工具。

日常开发使用 `make dev`，打包使用 `make build`。Tauri 自动管理本机 API；不要同时启动占用 18765 的另一个 API 实例。Docker Compose 仅用于可选的浏览器/API 调试，不提供原生桌面能力。

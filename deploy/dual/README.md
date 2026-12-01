# 双环境部署工具

[开发与上线流程初稿](../../docs/v3/development-release-workflow.md)说明 M01-B 的新命令及验收边界。[日常 STG、PROD 与回退](../../docs/v3/deployment.md)保留已安装控制器的历史接口，切换前须按环境确认控制器版本。

- `scripts/dual/deploy.mjs` 是 pnpm 客户端入口，`scripts/dual/release.py` 与 `scripts/dual/operations.py` 负责宿主机发布及持久化事务。
- `forced-command.sh` 与 `sudoers.example` 为 `f1release-stg`、`f1release-prod` 分别限定环境。两把执行公钥使用 `restrict,command="…/forced-command.sh stg"` 或 `restrict,command="…/forced-command.sh prod"`。独立审批者保管 `/etc/f1-dual/release-review`。通过隔离 Linux 和 STG 验收后，再单独批准安装。
- `build.sh`、`install-controller.sh`、服务配置和 `*.example` 为部署模板。
- `scripts/dual/` 保留首次初始化与断点恢复工具。首次上线手册和真实授权材料由维护者保存在本地私有归档。

本地运行 `python -B -m unittest discover -s scripts/dual -p "test_*.py"`。配置 `F1_DUAL_TEST_PG_BIN` 与 `F1_DUAL_TEST_BRIDGE` 并完成 `pnpm build` 后，可额外运行需要隔离 PostgreSQL 和本地 HTTP 的场景。

# 日常部署与维护

M01-D 已在正式宿主机通过验收。使用与目标环境绑定的受限执行身份。发布顺序见 [开发上线流程](development-release-workflow.md)。

日常 Codex 为每个环境选用专属受限 SSH 执行身份，通过 `F1_DEPLOY_HOST`、`F1_DEPLOY_KNOWN_HOSTS` 和 `F1_DEPLOY_SSH_KEY` 使用对应配置。严格校验主机密钥。所有者经独立管理通道审批。STG 浏览器使用获准的本机访问或独立受限隧道，部署身份禁止转发。

```sh
pnpm run deploy status stg
pnpm run deploy source stg "$COMMIT"
pnpm run deploy build stg "$COMMIT"
pnpm run deploy plan stg promote "$RELEASE" "$STG_OP" -
pnpm run deploy promote stg "$RELEASE" "$STG_OP" -
pnpm run deploy smoke-write stg "$RELEASE" "$SMOKE_OP" -
```

独立审核者根据 `source` 输出登记构建来源并审核封存制品。验收方私下保存 `smoke-write` 返回的 JSON。审批者通过独立管理通道复核 `version`、`manifestSha256`、`dataset`、`businessSmoke` 和封存回执。

切换到 PROD 受限执行身份，使用独立操作创建备份，再以返回的备份回执 ID 为同一制品生成晋升计划。

```sh
pnpm run deploy status prod
pnpm run deploy plan prod backup "$ACTIVE_RELEASE" "$BACKUP_OP" - > backup-plan.json
# 独立审批者核准备份后执行下一行。
pnpm run deploy backup prod "$ACTIVE_RELEASE" "$BACKUP_OP" -
pnpm run deploy plan prod promote "$RELEASE" "$PROD_OP" "$BACKUP_ID" > promote-plan.json
# 独立审批者核准晋升后执行下一行。
pnpm run deploy promote prod "$RELEASE" "$PROD_OP" "$BACKUP_ID"
pnpm run deploy status prod
```

审批者复查实际计划，将原始 JSON 封装为 `request` 并绑定 `executor`、`approver` 与带时区的 `expiresAt`。独立管理员安装 root 独占的限时批准文件。备份创建和晋升分别审批，详情见 [维护快速入口](maintenance-quickstart.md)。实际 PROD 验收后复核 PR 与运行内容，再合并 `main`。异常见 [回退手册](rollback-runbook.md)，完整门禁见 [发布清单](release-checklist.md)。

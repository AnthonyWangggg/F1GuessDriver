# 维护快速入口

新控制器命令待 M01-D 宿主机验收。日常发布见 [部署](deployment.md)，故障见 [回退手册](rollback-runbook.md)。

日常 Codex 使用对应环境的专用部署 SSH 身份，先运行 `pnpm run deploy status stg` 或 `pnpm run deploy status prod`，再保存原始计划 JSON。计划、身份和回执保留于私有工作区。审批者经独立管理通道查看计划、对照实际状态、STG 回执及备份验证证据。

```sh
node -e "console.log(require('node:crypto').randomUUID().replaceAll('-', ''))"
pnpm run deploy plan prod promote "$RELEASE" "$OPERATION" "$BACKUP_ID" > promote-plan.json
```

审批者使用以下离线命令封装已核对的计划。操作 ID、环境、制品、代次、迁移、数据 pin、备份和 STG 回执都来自计划文件。

```sh
umask 077
node -e 'const fs=require("node:fs"); const [file,executor,approver,expiresAt]=process.argv.slice(1); const request=JSON.parse(fs.readFileSync(file,"utf8")); if(!executor || !approver || executor===approver || !expiresAt || !/(Z|[+-]\d\d:\d\d)$/.test(expiresAt) || !(Date.parse(expiresAt)>Date.now())) process.exit(2); console.log(JSON.stringify({request,executor,approver,expiresAt},null,2))' promote-plan.json "$EXECUTOR" "$APPROVER" "$EXPIRES_AT" > operation-grant.json
```

管理员从独立通道重查计划，并按 `request.environment` 和 `request.operation` 安装 root 独占文件。具体路径以验收后的控制器配置为准。执行者使用同环境、同操作 ID 及同一备份 ID。先单独授权并执行 `backup`，再签发 `promote`、`rollback` 或 `recover`。将 `smoke-write stg` 返回的验收回执交给审批者。

基础设施使用独立维护授权及管理员紧急通道。维护期间暂停部署，记录变更前后有效配置、制品和 pin。STG HTTPS 入口为后续基础设施事项。

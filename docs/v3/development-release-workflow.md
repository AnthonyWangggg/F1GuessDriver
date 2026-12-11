# Driver Guess 3.0 开发与上线流程

M01-D 正式宿主机已于 2026-12-10 完成验收。日常操作使用本文命令，每次 PROD 写操作须取得独立精确授权。审批者与执行者的操作见 [部署](deployment.md) 和 [维护快速入口](maintenance-quickstart.md)。验收使用 [发布检查清单](release-checklist.md)，异常处置见 [回退手册](rollback-runbook.md)。

## 日常开发与修复

从当前公开 `main` 创建短分支，修复采用 `codex/fix-…`，功能采用 `codex/feature-…`。现有维护分支若含本地受限祖先，先在公开祖先上移植经过审核的文件差异，再核对完整可达对象。维护分支的私有证据保留在本地。

```sh
git fetch --no-tags origin main
git switch -c codex/fix-description origin/main
pnpm install --frozen-lockfile
```

使用支持的 Node 24 和 pnpm 11.25.0。按 [数据库说明](../P1-database.md) 核对独立 DEV 库、角色和认证快照。复制 `apps/server/.env.example` 为 `apps/server/.env`，只使用 DEV 凭据。使用规范的数据库维护连接执行迁移，应用连接单独配置。

```sh
pnpm db:check
pnpm db:migrate
pnpm dev
```

前端默认为 `http://127.0.0.1:5173`，后端存活检查为 `http://127.0.0.1:3000/api/health`。修复先复现，再运行受影响的测试。功能开发同步更新共享类型及相应测试。涉及数据时，使用开发或隔离夹具验证旧快照兼容性。

| 变更                                                     | 验证                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 文档、局部样式或可定向的小修复                           | `pnpm verify:quick --dry-run` 与 `pnpm verify:quick`                                                  |
| 一个完整功能阶段或跨模块改动                             | `pnpm verify:standard --dry-run` 与 `pnpm verify:standard`                                            |
| 正式公开、生产候选、重要依赖、数据库、认证或历史数据变更 | `pnpm verify:full --dry-run` 与 `pnpm verify:full`，使用独立测试配置                                  |
| 双环境控制器                                             | `python -B -m unittest discover -s scripts/dual -p 'test_*.py'`，并按变更覆盖 Linux 和隔离 PostgreSQL |

完整矩阵与夹具见 [验证规范](../verification.md)。独立恢复目标仍需明确选定。

## 公开审查、CI 与 GitHub 合并

```sh
git diff --check
pnpm security:scan
pnpm publication:check
```

核对文件清单、数据策略、第三方许可证据和新增可达对象。所有者批准精确候选及提交、推送范围后，暂存受审文件并提交。普通推送开发分支，创建指向 `main` 的 PR 并核对确切差异。应用开发分支按以下顺序完成交付。

1. 从稳定 `main` 创建开发分支。
2. 在 DEV 完成开发和定向验证。
3. 核对公开分发范围、许可及可达对象，按批准范围提交。
4. 普通推送开发分支。
5. 建立 PR，核对差异并等 CI 通过。保留 PR 开启。
6. 冻结候选提交和文件树，构建并封存 Linux 制品。
7. 在 STG 部署该制品并完成实际验收。
8. 核对 PROD 目标、精确发布审批及独立备份回执。
9. 向 PROD 晋升同一制品。
10. 完成 PROD 公网、业务及服务运行验收，保存回执。
11. 复核 PR 头、预合并树及其与实际生产发布内容的对应关系，同时检查自动化触发条件。
12. 验收通过后合并 PR 至 `main`。
13. 记录远程 `main`、生产源码 commit、制品摘要、数据快照、版本标签和验收回执。

生产发布期间冻结候选。PR 内容发生实质变化时，复验受影响的制品及业务。若 `main` 在期间变化，核对预合并树与已验收候选的差异，阻止未经生产验收的运行时变更混入。PROD 发布失败时保持 PR 开启。PROD 已通过但 Git 合并失败时保留正常运行的生产版本，记录待同步状态并处理 Git 问题。合并前检查 Actions、Webhook 和其他集成，防止合并触发额外部署。

纯 README、文档及确认不影响运行的改动，在公开审查及 CI 通过后可合并。纯赛事数据按独立数据发布流程办理。R21 源码补同步的生产验收已完成，CI 修复在 PR #2 验收后合并，无需再次发布。

```sh
git push origin HEAD:refs/heads/codex/fix-description
git ls-remote origin refs/heads/main
```

## Linux 制品与 STG

在获批的 Ubuntu 构建设施运行控制器。客户端通过 `F1_DEPLOY_HOST`、`F1_DEPLOY_KNOWN_HOSTS` 和 `F1_DEPLOY_SSH_KEY` 为 STG 和 PROD 分别选择受限的日常部署身份，严格校验主机密钥。审批与管理员通道独立。STG 沿用受控回环入口，浏览器验收使用独立获准的通道。STG 专用 HTTPS 入口保留为基础设施待办。

```sh
pnpm run deploy source stg "$COMMIT"
pnpm run deploy build stg "$COMMIT"
```

第一条在本地输出 Git、锁文件和上传归档的摘要。独立审核者将精确摘要与固定 Node、pnpm 及策略摘要记录在控制器信任目录后，第二条才会接受并构建来源。构建保持低权限隔离。归档由控制器封存，验证完全匹配的运行文件树。保存完整 release ID 和 manifest 摘要。独立审核者为该制品记录来源审查决议。生产复用经 STG 验收的同一份 Linux 制品。

```sh
pnpm run deploy status stg
pnpm run deploy plan stg promote "$RELEASE" "$STG_OP" -
pnpm run deploy promote stg "$RELEASE" "$STG_OP" -
pnpm run deploy smoke-write stg "$RELEASE" "$STG_SMOKE_OP" -
```

每次操作使用独立 32 位小写十六进制 ID，例如通过 `node -e "console.log(require('node:crypto').randomUUID().replaceAll('-', ''))"` 生成。默认就绪检查只读。独立的 STG 写入探针会创建或复用专用匿名会话，完成后留下 STG 验收收据。完整验收再用专用合成用户覆盖本轮业务变化，验证版本、回退目标和旧局。若 STG 使用内网入口，采用经审核的本机端口或专用隧道。TLS 校验失败时保留停止状态。

## PROD 发布、回滚与故障恢复

确认生产生命周期为 `PUBLIC_VERIFIED`，数据版本、迁移日志、活动代次和回滚点符合预期。备份与恢复验证见下节。生产操作由独立审核者按计划响应签发授权，执行账号只能请求固定控制器动作。每次批准精确生产制品、独立审核证明、STG 回执和本环境已验证备份。

```sh
pnpm run deploy status prod
pnpm run deploy plan prod promote "$RELEASE" "$PROD_OP" "$BACKUP_ID"
pnpm run deploy promote prod "$RELEASE" "$PROD_OP" "$BACKUP_ID"
pnpm run deploy status prod
```

记录目标和实际活动 release、应用进程、边缘版本、就绪与数据 pin。生产使用只读验收。日常控制器的主动业务探针只开放给 STG。发布停在待处理状态时核对私有操作记录、迁移日志、活动配置和服务状态。使用同一 ID 查询已提交结果。新的恢复操作用新 ID 绑定原事务；恢复自身中断后按原 ID 恢复。

```sh
pnpm run deploy plan prod rollback "$PREVIOUS_RELEASE" "$ROLLBACK_OP" "$BACKUP_ID"
pnpm run deploy rollback prod "$PREVIOUS_RELEASE" "$ROLLBACK_OP" "$BACKUP_ID"
pnpm run deploy plan prod recover "$ORIGINAL_RELEASE" "$RECOVERY_OP" "$BACKUP_ID"
pnpm run deploy recover prod "$ORIGINAL_RELEASE" "$RECOVERY_OP" "$BACKUP_ID"
```

STG 通过同样接口显式使用 `stg`，并将未指定的备份写为 `-`。回退目标必须是该环境记录的前一个制品。恢复要求原代次和旧应用仍与实际数据库、数据版本及配置兼容。兼容性未知或前置状态变化时停止，并保留可审计证据。应用回滚不执行数据库恢复。

## 备份与数据库恢复

生产备份使用独立操作和审批，备份步骤本身不需要已有备份 ID。控制器按环境写入受控位置，在独立 socket-only PostgreSQL 验证归档后生成回执。管理员另外核对数据覆盖、角色和 ACL、配置与密钥的安全存放、保留周期、加密异地副本及恢复目标。控制器内建探针验证范围有限，完整灾备演练使用独立环境。

```sh
pnpm run deploy plan prod backup "$ACTIVE_RELEASE" "$BACKUP_OP" -
pnpm run deploy backup prod "$ACTIVE_RELEASE" "$BACKUP_OP" -
```

DEV 有独立目标工具。显式确认 `DATABASE_URL`、独立空库的 `RESTORE_DATABASE_URL`、所在集群、排序、时区和备份密钥来源后，按 [数据库备份运维说明](../production.md) 操作。恢复命令只用于已批准的独立目标。生产数据库恢复或切换须另外批准，并核对备份时点之后的写入。

```sh
pnpm db:backup
pnpm db:restore --file "$DEV_BACKUP_FILE"
```

## 赛事数据独立发布

为单次赛事搜集固定来源、许可和身份映射。使用私有证据，在副本先校验现有快照、导入或试算、确认幂等及受保护表摘要。以独立环境备份和恢复证据批准实际写入。快照的生成与 pin 启用分别验收，在正式启用前保留旧版及所有被引用版本。

```sh
pnpm data:check-inputs
pnpm data:verify-p32
pnpm data:check-legacy
pnpm run deploy plan stg pin "$ACTIVE_RELEASE" "$VALID_DATASET" "$STG_PIN_OP" -
pnpm run deploy pin stg "$ACTIVE_RELEASE" "$VALID_DATASET" "$STG_PIN_OP" -
pnpm run deploy plan prod pin "$ACTIVE_RELEASE" "$VALID_DATASET" "$PROD_PIN_OP" "$BACKUP_ID"
pnpm run deploy pin prod "$ACTIVE_RELEASE" "$VALID_DATASET" "$PROD_PIN_OP" "$BACKUP_ID"
```

事故恢复和实际写入各自按环境审批。统一的赛事增量导入入口尚未验收。历史 R21 脚本以其专项目标为限，后续赛事须先验证对应输入、许可和变更计划。

## 基础设施维护

单独提请 Node、pnpm、控制器、SSH、sudoers、systemd、Nginx、证书或数据库主机维护授权。提前采集文件摘要、有效策略、工具链、服务和边缘版本，记录生效时间、回退方案及维护窗口。共享控制器采用一个覆盖 STG 和 PROD 的独立窗口。先在隔离设施验收两环境，正式窗口内先确认管理员紧急通道。实际重启范围须在维护授权中列明。

```sh
systemctl show f1-dual@stg.service f1-dual@prod.service -p Id -p User -p Group -p ActiveState
visudo -cf deploy/dual/sudoers.example
```

第一条适用于已有权限的 Linux 只读采证。第二条在隔离环境校验模板，实际加载另行授权。

## 日常发布检查清单与最小路径

- [ ] 精确变更范围，合适的验证等级，锁文件与第三方许可证据。
- [ ] 公开候选摘要和所有权审批，PR 差异及开发分支 CI。
- [ ] Linux 制品封存和独立来源证明，STG 实测及回执。
- [ ] 生产目标、活动代次、pin、迁移状态、备份回执及限时授权。
- [ ] 发布后只读验收，记录操作 ID、回执、可用回滚点和值班交接。
- [ ] 生产验收通过后复核并合并应用 PR，核对远端 `main` 及其与生产制品的映射。

| 类型                | 最小路径                                                           |
| ------------------- | ------------------------------------------------------------------ |
| 文档更新            | 定向格式、公开审核、PR 与 CI                                       |
| 局部 BUG            | 独立复现、定向回归、分支 CI。应用修复依序通过 STG、PROD 验收后合并 |
| 功能、依赖或 Schema | Standard 或 Full、分支 CI、冻结 Linux 制品、STG、PROD 验收后合并   |
| 纯赛事数据          | 审核输入、独立备份、试算与认证快照、STG pin、PROD 精确 pin 授权    |
| 应用故障            | 只读定位、相容应用回退或显式事务恢复。需要恢复数据库时独立审批     |
| 基础设施            | 有效配置采证、隔离和 STG 演练、独立维护授权及复核                  |

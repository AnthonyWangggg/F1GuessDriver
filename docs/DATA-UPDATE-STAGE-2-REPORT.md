# F1 Driver Guess 3.0 数据更新第二阶段报告

2026 年 11 月 25 日（北京时间）
第一阶段：[赛事数据报告](DATA-UPDATE-REPORT-2026-11-25.md)

## DEV 迁移与数据保留

DEV 从 `0000–0006` 的 7 条迁移升级为 `0000–0014` 的 15 条。实际缺少 8 条已提交的迁移，涉及旧每日及匹配、身份、积分、3.0 模式、BO3、BO3 积分判定、无邮箱账号。公开 schema 从 18 张业务表增至 57 张，另有 1 张 Drizzle 日志表。完整的表名、行数和内容摘要保存在本地证据目录的 `dev-migrated.json` 和 `dev-after.json`。

| 对象               | 迁移前        | 迁移后        |
| ------------------ | ------------- | ------------- |
| 正式迁移日志       | 7             | 15            |
| 已有对局           | 828           | 828           |
| 已有猜测           | 1,246         | 1,246         |
| 数据快照           | 5             | 5             |
| 车手统计快照       | 4,406         | 4,406         |
| 车队时间线         | 1,570         | 1,570         |
| 未验证的外键约束   | 0             | 0             |
| 场次结果／杆位事实 | 26,335／2,335 | 26,335／2,335 |

迁移 SQL 按仓库原有 Drizzle journal 重放。隔离集群同时使用空库加官方 Drizzle migrator 构造当前参考结构。迁移后的参考目录、隔离恢复库、实际 DEV 目录摘要均为 `5e7f9dd8f25d4ff4eb6f3db6004ef0cb73a8b7e871a001a4a6d50209d8b1eba2`。锁定 journal SHA-256 为 `33370af9c67814fc1411d2432da8fd2d421c55e941e144b5820ba476a7f473c4`。列、约束、索引、触发器和函数均纳入目录比对。

迁移事务锁定原表，验证日志前缀，并比较 18 张原业务表所有原列和行数。旧局保留所有者哈希、旧版本和状态。新增列采用正式迁移定义的 `mode_contract='legacy'`、`principal_id=NULL`、`revision=1`。账号、用户主体、每日挑战与积分没有为旧局补造记录，39 张新增表初始均为空。历史数据和快照没有重算。新迁移入口限于本地目标，生产的签名迁移工具、正式 SQL 和服务器角色配置保持原有流程。

DEV 最新 v3 为 `f1-2026-11-25-922324e8777f3e34`，认证截止日仍为 2026-11-25。赛历仍含未举行轮次，最新有成绩的比赛是 R21。新手、普通、历史困难的答案池分别为 100、255、786。快照元数据、统计与时间线摘要在两个阶段的盘点中一致。

新快照内容 SHA-256 为 `922324e8777f3e34259031da3107e14fb6f8d00825b9c652ec5e73d72ceed58f`。逐一重算了数据库归档的 29 份来源文件 SHA-256，全部匹配。完整文件清单见私有 `local-private/data-update-stage-2/source-and-api.json`，该清单 SHA-256 为 `dd24a51bc9e92ab635866cca0f41b4afc929220dd95a023a3093d00b8bcaab06f`。

## 备份与隔离恢复

两份备份分别使用独立 PG18 集群中单独创建的空库，恢复库与实际 DEV 使用不同端口及数据目录。备份工具验证 AES-256-GCM、恢复归档、比对清单的逐表行数与内容摘要。账号凭据和备份密钥保存在私有配置。

| 加密备份                                                                  | 隔离恢复目标                         | 结果                                            |
| ------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------- |
| 第一阶段迁移前 `2026-11-25-7ba63244-2d51-442c-a7b2-6fd9395e4ede.f1backup` | `f1_restore_test_stage2_previous_cn` | PASS，19 表，约 10.88 秒                        |
| 第二阶段迁移前 `2026-11-25-87c7f698-886e-4edf-9914-12cf843eb6ae.f1backup` | `f1_restore_test_stage2_current_cn`  | PASS，19 表，约 12.51 秒，随后完成 8 条迁移演练 |

第一次试恢复采用 C 排序和 UTC，数据已恢复至隔离目标但摘要校验失败。在匹配 DEV 的 `Chinese (Simplified)_China.936` libc 排序和 `Asia/Shanghai` 会话时区的两个新空库重试，通过原工具的完整摘要校验。两份归档恢复后均核对 828 局、1,246 条猜测和各自的快照状态。实际 DEV 从未作为恢复目标。

两份加密归档 SHA-256 分别为 `ce70bd1f3e9c6fbcf0c4eb200576bd9e08a4227091292d2e56cfef4025671f37` 和 `f49bb12576ff72c981e4e0a6a4279bfcf4393e90435aada8f80cad025958d022`。

复现时，先从当前 DEV 环境执行 `pnpm db:backup`。在独立 PG18 集群创建空数据库并核对端口、数据目录、时区和排序，再通过私有配置分别设置 `DATABASE_URL`、`RESTORE_DATABASE_URL`、`BACKUP_DIR`、`BACKUP_KEY_FILE` 并执行 `pnpm db:restore --file <归档>`。参考库以正式 Drizzle migrator 初始化。使用 `scripts/migrate-local-dev.ts --mode inspect` 保存参考结构，`--mode rehearse --receipt <参考证据>` 演练，随后 `--mode apply --receipt <演练证据>` 应用于 DEV，所有命令均指定私有 `--output`。旧快照校验使用 `pnpm data:verify-p32` 与 `pnpm data:check-legacy`。

## 13 名车手的核查及汉化

使用 DEV 受保护记录、锁定 F1DB v2026.16.0 的同一车手记录、赛车档案及比赛／车号比对。下表给出 DEV 历史生日、国籍和一条已比对赛事见证。国际汽联国籍按竞赛记录填写。存在来源冲突的出生日期保持原档，并记录异读。多数新增中文是项目音译，罗杰·潘世奇采用保时捷中文，其余来源详列在目录中。[F1DB 固定版本](https://github.com/f1db/f1db/releases/tag/v2026.16.0)

13 名车手的逐人对照证据由维护者保留。公开出处包括固定版本的 F1DB、赛事官方发车表及赛车档案。审核保留存在冲突的原记录并记录异读。

先前错误的人物来源与车队标签由本轮的显示目录证据替换。1977 南非站官方发车表同时列出荷兰的 Boy Hayje（33 号）和美国的 Brett Lunger（30 号）。`hayje` 原始姓氏字段保留用于源记录追溯，API 返回已核实的 Hayje，旧完整搜索词 Boy Lunger 仍可搜索。同一稳定 ID 继续用于现有对局。Brett Lunger 保持独立身份。[Boy Hayje 车手档案](https://www.oldracingcars.com/driver/Boy_Hayje)

全库中文显示覆盖从 869/882（98.53%）提升至 882/882（100%）。目录修订为 `zh-2026-11-25-2`。359 份第一阶段项目译写均进入按 ID 的本地比对，其中 264 位属于最新答案池，326 条可由固定档案的姓名及生日或已审核映射交叉确认。33 条需跟进不同语言的名字、旧档案范围或日期冲突。优先复核近年的练习车手、具较多起步经历的历史车手和日本原名，共 28 人。鲋子田宽、服部尚贵、野田英树及高原敬武已补来源，前三人加入原始日文汉字查找。其余低频姓名的地区拼写及读音仍可复核。明细位于私有 `transliterations.json`。[F1 新人练习记录](https://www.formula1.com/en/latest/article/which-rookie-drivers-are-getting-fp1-outings-at-the-sao-paulo-grand-prix.3DAnL1BS38Gu5KKzU70aBJ) · [丰田赛车档案](https://gazoo.com/feature/quiz/20/03/13/) · [Honda 档案](https://www.honda-ml.co.jp/newsrelease/motegi/2011/07/0715_indyjapan.pdf)

## 测试、发布门禁与候选制品

运行结果汇总见以下验收记录。本轮仅变更本地迁移入口、姓名目录、公开车手姓名映射、相应测试及维护文档，延续第一阶段的数据维护代码。现有 UI 设计、游戏规则、快照统计和迁移 SQL 无需调整。

| 验证                   | 状态 | 实际结果                                                                                                                                        |
| ---------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 两次备份恢复及迁移演练 | PASS | 两份归档均校验 19 表，演练与 DEV 均通过正式 3.0 参考目录比对                                                                                    |
| 上阶段 4 项失败        | PASS | `v3-database` 的 1 项历史兼容及 `profile-database` 的 v1、v2、v3 三项终局测试通过。隔离副本上 `pnpm test:game-database` 总计 22 项通过，9.31 秒 |
| 锁定快照 / 搜索        | PASS | 29 份赛事证据逐份比对，新旧 v3 上 12 项英语、汉语及相邻身份查询通过                                                                             |
| Full 单测及业务集成    | PASS | 654 项通过，51 项跳过，446.49 秒。已配置专用模式、BO3、身份、账号、积分、全功能和最终角色夹具                                                   |
| 单独身份与积分夹具     | PASS | 身份 37 项与积分 40 项，合计 77 项通过                                                                                                          |
| 常规 `pnpm test`       | PASS | 510 项通过，195 项按现有运行配置跳过，23.72 秒                                                                                                  |
| 升级后真实题库业务试验 | PASS | 在隔离副本上，真实 R21 快照的三档快速游戏创建、恢复和揭晓通过。每日挑战生成三条本地试验记录且答案互不相同。积分激活仅在隔离副本                 |
| 许可证清单生成         | PASS | 使用本地主机 pnpm 包索引生成 331 项，无须增补依赖人工审查清单，约 7.93 秒。现存公开许可审批事项仍待所有者处理                                   |

Full 内格式（19.68 秒）、类型（25.89 秒）、构建（14.07 秒）、秘密扫描（205.42 秒）、认证数据库导入（8.87 秒）、游戏数据库（13.52 秒）、历史杆位（6.90 秒）和旧快照（3.00 秒）均通过。首次 Lint 因本地脚本的类型辅助函数只用于类型而失败。修正后 `pnpm exec eslint .` 与 `git diff --check` 均通过。

公开门禁实际执行，证据记录真实 Git 索引未改动。结果为 `FAIL`，仅有 `exact-candidate-owner-review-required` 和 `OWNER_APPROVAL_REQUIRED`。精确审批应以本文定稿后重新生成的私有候选收据为准。

- 3.0 浏览器 E2E PASS，模式 13 组、BO3 10 组，共 73.76 秒。Firefox 和 WebKit 各 1 项 PASS，共 26.60 秒。视觉回归 PASS，验证 7 个界面各两种尺寸并留下 14 张截图，76.34 秒。
- 正式模式 API 与前端构建 PASS。Windows 本地打包 PASS（14.36 秒），制品检查 PASS（21.90 秒），包内生产模式 HTTP 冒烟 PASS（6.66 秒）。检查 6,128 个文件，0 个阻塞，8 条为已有第三方示例提示。运行制品里的 API 入口、前端入口和姓名公告与正式构建输出逐字节对应。检查同时验证依赖链接范围、迁移完整性及非法公开素材。29 份原始赛事证据、备份及凭据留在私有目录。
- `pnpm verify --refresh` 的初次总结果为 FAIL。Lint 已单独修复并复跑通过，门禁仍要求所有者批准。所有数据库、E2E、跨浏览器、视觉及制品步骤本轮已实际执行。这一阶段最初缺失的所有 Full 夹具变量均使用现有本地工具配置。

| 候选证据                       | 标识或摘要                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| 源码基线（工作树候选尚未提交） | `c4b25abfe65a585b0b41d545074353bad6c50bb9`                                                                                              |
| 候选源码文件清单及精确摘要     | `local-private/data-update-stage-2/approval-review.json`，取其 `candidateSourceSha256`。逐文件清单在配套的 `publication-candidate.json` |
| Windows 候选目录               | `release/c008bd5b-b42f-4ef0-9bb5-d8f6b25d34fd`，Node v24.22.1                                                                           |
| Windows 制品文件树 SHA-256     | `e6c89cffce467d0daba49ed7d7eccd614a7d3bf6a999ad72b8c3dfb1bebb2fba`                                                                      |
| Windows 制品官方清单 SHA-256   | `fc3dee0dbe3bfe3d6eaa4956cd18edbed4d2db66f7cf4a17f43227ebf3a0fd6c`                                                                      |
| 冻结锁文件 SHA-256             | `70ec722148538b101278fd9a9c0217d93bc8fb3f67b50f3fc2e077d6cc5e4167`                                                                      |
| Linux 服务端运行包             | NOT_RUN，本机没有可用的 Ubuntu 24.04 构建环境                                                                                           |

Windows 制品的逐文件 SHA-256 与内部链接清单见私有 `windows-artifact.json`。源码候选、Windows 制品与今后 Linux 制品的摘要分别验收。

## STG 操作方案与审批

服务器阶段从独立 STG 数据库备份和隔离恢复验证开始。环境拥有独立账号、STG 制品及数据目录。核对 15 条迁移日志以及目标角色和对象，已处于 3.0 的 STG 对本轮仅需数据与版本切换。授权后按第一阶段报告使用其 STG 备份命令、恢复验证及数据更新试算，源摘要应为 `addc65127d5ae2e285af485957749082893358aa79df7b4bba3c1a3cdfa70d35`。若 STG 已拥有一致快照，验证数据库并保留其现状。部署配置将 `GAME_DATASET_VERSION` 固定为 `f1-2026-11-25-922324e8777f3e34`，服务重启后核对就绪状态、旧局、新旧题库、中文及英文搜索、匿名及登录、每日挑战、BO3 和积分。维护人员保留旧静态资源、旧运行制品和原数据固定值，失败时按既有 `pnpm deploy rollback` 回退应用并恢复旧版本固定值。已绑定新快照的用户局继续可读。数据库回退仅用该环境自己的备份，隔离验证并审查更新后的写入。[第一阶段 STG 命令](DATA-UPDATE-REPORT-2026-11-25.md#stg--prod-服务器操作方案) · [3.0 部署手续](v3/deployment.md)

所有者需确认最终源码候选摘要、对应平台运行制品摘要、公开文件和数据的许可范围，以及以后对准确 STG 目标、数据版本和回滚点的操作授权。混合来源原始输入、备份、用户数据、生产凭据及审批材料保存在私有目录。STG 正式部署与 PROD 晋升分别授权。

以下为获准后按顺序执行的 STG 命令。先在备份控制器中验证归档可独立恢复，并取得回执。应用端固定值通过 `/etc/f1-dual/stg.env` 的维修流程更新。

```sh
umask 077
stg_backup="/srv/f1-dual/backups/stg/data-update-$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 0700 "$stg_backup"
runuser -u postgres -- pg_dump -p 5432 -Fc -d f1dg3_stg > "$stg_backup/database.dump"
pg_restore --list "$stg_backup/database.dump" > "$stg_backup/archive.toc"
sha256sum "$stg_backup/database.dump" > "$stg_backup/SHA256SUMS"
# 使用控制器的独立 socket-only 集群生成恢复验证回执
# 从私有配置提供 STG 的短时维护数据库连接
pnpm exec tsx scripts/update-2026-las-vegas.ts --environment stg --source-dir "$AUDITED_INPUT_DIR"
pnpm exec tsx scripts/update-2026-las-vegas.ts --environment stg --source-dir "$AUDITED_INPUT_DIR" --apply addc65127d5ae2e285af485957749082893358aa79df7b4bba3c1a3cdfa70d35
pnpm exec tsx scripts/audit-data-update.ts --as-of 2026-11-25 --output "$STG_PRIVATE_AUDIT_PATH"
pnpm deploy stg "$REVIEWED_GIT_COMMIT"
```

**结论：DEV 数据迁移、汉化及本地验收已完成，当前候选仍未达到 STG 可部署条件。** 开放条件包括所有者确认精确源码候选及数据／许可证范围、绑定审查后的提交、生成并检查 Ubuntu 24.04 平台运行包，以及单独授权 STG 的具体数据库目标与备份回滚点。低频译名的人工复核可继续使用本轮证据清单。STG、PROD 本轮均未连接。

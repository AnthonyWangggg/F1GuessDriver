# F1 Driver Guess 3.0 数据更新报告

2026 年 11 月 25 日（北京时间）

## 结果与范围

DEV 已更新至 2026 R21 拉斯维加斯站。新快照 `f1-2026-11-25-922324e8777f3e34` 通过本地数据校验，规则版本仍为 `v3`。已实际验证 DEV API 默认返回新快照，显式指定旧版本仍能查询原答案池。服务器 STG 和 PROD 等待人工确认。本轮服务器未连接、未写入、未发布。

本轮基线为 Git HEAD `c4b25abfe65a585b0b41d545074353bad6c50bb9`。配置的 DEV PostgreSQL 是 localhost 的 `f1_driver_guess`，PostgreSQL 18.6，迁移日志有 7 条。该库保有旧游戏会话和猜测记录。仓库最新迁移为 `0014_account_no_email`，因此 DEV 业务表与 3.0 服务器架构有差异。服务器环境的架构、命令及数据库名称以仓库部署工具为证，实时行数、迁移和有效配置待后续服务器预检。

| 口径               | 更新前          | 更新后                                                          |
| ------------------ | --------------- | --------------------------------------------------------------- |
| 已有成绩的最后一轮 | R16，2026-10-04 | R21，F1 当地日期 2026-11-21，Jolpica UTC 及 DEV 日期 2026-11-22 |
| 可用 v3 统计截止日 | 2026-10-08      | 2026-11-25                                                      |
| 车手／车队最新积分 | R16 车手积分    | R21 车手 25 条、车队 11 条                                      |
| 赛历最后一站       | R23，2026-12-06 | R23，2026-12-06                                                 |

R22、R23 保留赛历条目，成绩行仍为零。[F1 官方赛历与成绩](https://www.formula1.com/en/racing/2026) · [F1 官方赛季成绩](https://www.formula1.com/en/results/2026/races)

## 数据机制与赛事更新

现有 Jolpica 导入器用 `import_runs`、`import_pages` 保存分页缓存及断点，以稳定源 ID 清洗正赛、资格和积分。F1DB 锁定版和官方档案为历史杆位、身份及特殊比赛的校验来源。现有模型的正赛和车手积分分别进入 `race_results`、`driver_seasons`，杆位存入 `pole_audits`、`race_poles`，生涯统计与效力阶段按数据版本入库。排位、冲刺、发车和最快圈证据可通过本批次的 `import_pages` 与正赛原始 JSON 回溯。模型没有独立排位、冲刺或车队积分表，本轮复用现有证据存储。

DEV 实际缺 R17–R21。Jolpica 的四站单站正赛请求以及试探的单站排位、冲刺接口返回 HTTP 403。已取得 Jolpica 赛历、R21 正赛和轮次标明 R21 的两份积分榜。F1DB v2026.21.0 数据包下载超时，本批次以 F1 官方五站分类和授予结果入库。R21 用 Jolpica 逐车交叉核对号码、身份、车队、圈数、积分、分类和 DNS。两份积分榜与 F1 官方逐条对齐。车手积分由 R16 旧值加五场正赛及新加坡冲刺成绩逐人对账。R1–R21 的冠军及冠军圈数与官方汇总一致。历史校验维持 11 场 Indy 500 和既有参考车手统计检查。R1–R16 未逐车逐项重取历史分类。[Jolpica 接口文档](https://github.com/jolpica/jolpica-f1/blob/main/docs/README.md) · [官方车手积分](https://www.formula1.com/en/results/2026/drivers) · [官方车队积分](https://www.formula1.com/en/results/2026/team)

| 轮次           | 正赛领奖台，按名次           | 授予杆位 | 最快圈   | 正赛 / 排位 / 最快圈记录 |
| -------------- | ---------------------------- | -------- | -------- | ------------------------ |
| R17 新加坡     | 维斯塔潘、勒克莱尔、安东内利 | 维斯塔潘 | 勒克莱尔 | 22 / 22 / 22             |
| R18 美国       | 安东内利、勒克莱尔、维斯塔潘 | 安东内利 | 勒克莱尔 | 22 / 22 / 22             |
| R19 墨西哥城   | 维斯塔潘、汉密尔顿、安东内利 | 汉密尔顿 | 汉密尔顿 | 22 / 22 / 22             |
| R20 圣保罗     | 诺里斯、维斯塔潘、哈贾尔     | 诺里斯   | 安东内利 | 22 / 22 / 21             |
| R21 拉斯维加斯 | 维斯塔潘、诺里斯、皮亚斯特里 | 维斯塔潘 | 劳森     | 22 / 22 / 21             |

每站另外归档 22 条官方发车位。R17 冲刺正赛与冲刺排位各有 22 条，R18–R21 无冲刺。圣保罗的博塔斯与拉斯维加斯的阿尔本为 DNS，两人的对应最快圈保持缺失。拉斯维加斯排位最快是安东内利，罚退后官方杆位获授维斯塔潘。入库杆位来自官方获奖表。退赛和未起步保留原始分类，计数以正式起步和分类为准。[F1 冲刺赛历](https://www.formula1.com/en/latest/article/how-does-the-f1-sprint-race-format-work-in-2026.3PyLPAazrBNe8kQIS3wOfY) · [官方杆位奖](https://www.formula1.com/en/results/2026/awards/pole-positions) · [FIA 拉斯维加斯排位复核](https://api.fia.com/news/f1-antonelli-fastest-las-vegas-qualifying-verstappen-inherits-pole-position)

因平川亮的历史目录记录缺统计国籍，从精确匹配的 Jolpica 车手数据补录 `JPN` 及所缺身份资料，官方车手积分表交叉确认。新增拉斐尔·卡马拉，原有车手 ID 保留。新快照的全历史共有 1,170 场正赛与正式杆位，26,335 条正赛成绩，历史校验报告 0 条异常。世界冠军口径仍用已经完成并获审定的赛季积分榜。

## 题库、历史兼容与缓存

3.0 的题库是 `dataset_versions`、`driver_stats` 和 `driver_career_timelines`，服务端基于合格快照生成快速游戏、每日挑战、BO3 的答案。项目无静态赛事问答题表，也没有收藏／错题题目关联表。按现有产品结构，本次新增合格答案 2 名，新增 882 条新版本车手快照并为 786 名合格车手保存时间线。新增独立赛事问答题为 0。历史累计指标从正式比赛事实校验和聚合，2026 排名只更新积分证据，难度资格与抽样规则沿用 v3。

| 答案池                   | 更新前 | 更新后 |
| ------------------------ | -----: | -----: |
| 新手（现代 89、传奇 11） |    100 |    100 |
| 普通                     |    254 |    255 |
| 历史困难                 |    784 |    786 |

本批次报告重复身份、成绩、快照条目或无效核心属性的错误为 0。已有 784 个合格答案中，22 人的累计指标在新版本得到更新。22 人的起步数、3 人的分站胜场、7 人的领奖台次数、4 人的杆位发生变化，人数可重叠。跨局重复抽到同人是正常游戏行为。已创建的游戏、每日挑战与 BO3 继续引用各自锁定版本。四个已有快照的元数据、统计与时间线摘要一致。DEV 现有 828 局、1,246 条猜测的全表摘要完全一致，外键未验证约束为 0。当前 DEV 缺少 3.0 的每日、BO3、账号和积分业务表，这些表的更新前后保真需要在具备该架构的隔离测试和 STG 验收。

固定输入符合既有历史快照的哈希。更新会归档参与旧哈希的目录和积分输入，历史认证读取归档时仍重新校验原有哈希及原日期范围的比赛数据。纠正了历史杆位检查未按 audit ID 查询 Indy 的问题。数据库已有多份杆位审计时，单次校验只数其认证范围内的 11 场。

本地未指定 `GAME_DATASET_VERSION` 时服务选最新 valid v3。服务器部署工具有该变量，实际发布需核对并切换版本固定值。快照及每日已生成的题目属于持久业务记录。缓存清理仅在实际部署边缘规则为更新前资源提供旧内容时进行，范围为入口 HTML 和带版本的 API 响应。构建后的哈希静态资源随版本生效，保留旧制品供回退。

## DEV 各表记录数

| 表                           | 更新前 | 更新后 |
| ---------------------------- | -----: | -----: |
| drizzle.__drizzle_migrations |      7 |      7 |
| constructor_aliases          |    214 |    214 |
| constructors                 |    214 |    214 |
| dataset_versions             |      4 |      5 |
| driver_aliases               |  1,873 |  1,876 |
| driver_career_timelines      |    784 |  1,570 |
| driver_constructor_stints    |  3,352 |  3,354 |
| driver_seasons               |  3,129 |  3,131 |
| driver_stats                 |  3,524 |  4,406 |
| drivers                      |    881 |    882 |
| game_guesses                 |  1,246 |  1,246 |
| game_sessions                |    828 |    828 |
| import_pages                 |    470 |    477 |
| import_runs                  |      1 |      2 |
| pole_audits                  |      1 |      2 |
| race_poles                   |  1,165 |  2,335 |
| race_results                 | 26,225 | 26,335 |
| races                        |  1,172 |  1,172 |
| seasons                      |     77 |     77 |

## 中文姓名覆盖

实际显示中文从 507/881（57.55%）升至 869/882（98.53%）。数据库原生 `display_name_zh` 始终仅 3 条，这是展示目录叠加前的种子数。新增 362 个展示名，其中 359 个为项目译写、3 个有赛车来源，另修正 7 个既有显示名，全量清单见文末。英文名字、ID 和历史关联仍用于英文查找与数据关联。对旧局答复、搜索、猜测表格和终局展示检查了共享目录调用。积分页面统计的是用户分数，赛车车手不会作为用户积分名称参与排名。

13 条记录保留英文。逐人身份问题见文末。对首次录用的 359 个项目写法，可按文末名单复核读音、地域变体、印第安纳波利斯赛事原名。历史目录中 483 条相同来源社区标签维持其原审核状态。本轮对百科消歧义字样、重复分隔符、同一格混放多个译名做定向修正。旧拼写在身份明确时继续可搜。[姓名维护说明](localization.md)

按实际搜索规则标准化后，869 个中文显示名之间无整名重复。183 名车手有两个以上不同的标准化中文搜索词，网页和 API 仍只返回一个首选展示名。地区译法及简称仍可用于查找。

## DEV 复现、证据及回滚

锁定输入保存在 `local-private/data-update-2026-11-25/upstream/`。五站官网地址使用赛事 ID 1296–1300 的 `race-result`、`qualifying`、`starting-grid` 和 `fastest-laps`，新加坡另含 `sprint-results`、`sprint-qualifying`。同目录含官方杆位、车手积分、车队积分、赛季成绩页和 Jolpica 四份 JSON。原始输入和申请发布的部署制品分开管理。

```sh
pnpm build
pnpm exec tsx scripts/audit-data-update.ts --as-of 2026-11-25 --output local-private/data-update-2026-11-25/before-next.json
pnpm db:backup
pnpm exec tsx scripts/update-2026-las-vegas.ts --environment dev --source-dir local-private/data-update-2026-11-25/upstream
pnpm exec tsx scripts/update-2026-las-vegas.ts --environment dev --source-dir local-private/data-update-2026-11-25/upstream --apply addc65127d5ae2e285af485957749082893358aa79df7b4bba3c1a3cdfa70d35
pnpm exec tsx scripts/audit-data-update.ts --as-of 2026-11-25 --output local-private/data-update-2026-11-25/after-next.json --official-summary local-private/data-update-2026-11-25/upstream/races.html
pnpm data:verify-p32
pnpm data:check-legacy
```

首次提交约 18 秒。重放约 22 秒，五站与新快照全部复用，19 张表内容摘要一致。事务使用串行化隔离与历史导入 advisory lock。若校验失败，整批回滚。DEV 备份 `2026-11-25-7ba63244-2d51-442c-a7b2-6fd9395e4ede.f1backup` 为 AES-256-GCM 加密包，含 19 张表的同一快照摘要，大小 9,190,260 字节。密钥由现有备份工具独立保管。测试了备份创建，恢复演练需要另行批准的独立空库。

数据激活回滚可先固定为 `f1-2026-10-08-994df511b40814a5`，停止用新快照生成后续对局。已经引用新快照的会话仍可读取并完成。只有发生实际数据损坏时才恢复备份，在另行批准的空库使用 `pnpm db:restore --file <加密备份路径>`，比对包内摘要，并审查备份后用户写入后再决定切换。

## STG → PROD 服务器操作方案

1. 每个环境使用其独立连接、角色和备份。核对数据库名 `f1dg3_stg` 或 `f1dg3_prod`、实际 schema、当前 `GAME_DATASET_VERSION`、绑定的制品及状态，运行只读盘点并保存用户相关表摘要。若原赛季进度或历史基础版本与候选不同，先分析差异。
2. 分别在所属环境做本库备份。以下示例用于获准的服务器管理员会话。备份目录按现有部署工具私有布局保存，执行账号及端口按宿主配置确定。

```sh
# STG 单独执行
umask 077
stg_backup="/srv/f1-dual/backups/stg/data-update-$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 0700 "$stg_backup"
runuser -u postgres -- pg_dump -p 5432 -Fc -d f1dg3_stg > "$stg_backup/database.dump"
pg_restore --list "$stg_backup/database.dump" > "$stg_backup/archive.toc"
sha256sum "$stg_backup/database.dump" > "$stg_backup/SHA256SUMS"

# PROD 单独执行
umask 077
prod_backup="/srv/f1-dual/backups/prod/data-update-$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 0700 "$prod_backup"
runuser -u postgres -- pg_dump -p 5432 -Fc -d f1dg3_prod > "$prod_backup/database.dump"
pg_restore --list "$prod_backup/database.dump" > "$prod_backup/archive.toc"
sha256sum "$prod_backup/database.dump" > "$prod_backup/SHA256SUMS"
```

先逐条核对命令退出状态和非空归档。核准后按现有控制器的独立 socket-only 集群恢复验证方式生成恢复回执，然后再运行数据库更新。上述 `--list` 检查只验证可读目录。[备份与恢复规范](production.md) · [双环境控制器](../scripts/dual/release.py)

3. 在维护 checkout 构建工具，从批准通道传入各自短时写入连接至进程 `DATABASE_URL`，传输已锁定的输入目录。本批次复用现有 schema，执行前核对当前对象和角色权限。先用 `pnpm exec tsx scripts/update-2026-las-vegas.ts --environment stg --source-dir <获准证据目录>` 试算，核对摘要及版本，批准提交时加 `--apply <已核对摘要>`。PROD 用相同命令和同一批输入，把 `--environment stg` 改为 `--environment prod`。分别比较旧版、业务表与新答案池。DEV 备份只留在 DEV 证据链。
4. STG 更新并验收后再提交 PROD。汉化需构建 API 和前端制品来同步搜索和显示，服务器 app 固定值切换需对应的服务重启。数据库事务本身可在线执行，部署工具重启和切换时可能发生短时中断，持续时间以 STG 演练与实际服务探针为准。验证环境状态、匿名与登录流程、已有会话、每日和 BO3，以及新快照、轮次和中英文搜索。[3.0 发布与回退流程](v3/deployment.md)
5. 失败后保持旧版本固定值并恢复旧构建。按需要使用现有部署回退入口。服务已产生对新快照的引用时，保留新条目供这些会话读取。遇到数据损坏先隔离恢复该环境自己的备份，复核恢复点之后的身份、积分和游戏写入，再另行批准切换。

## 本轮改动与验证

- `scripts/update-2026-las-vegas.ts`、`scripts/lib/official-results.ts` 实现锁定证据读取、对账、事务试算和版本追加。`scripts/audit-data-update.ts` 输出全表摘要、版本和全库车手覆盖并对照官方赛季成绩。
- `scripts/lib/pole-snapshot.ts`、`scripts/verify-p32.ts` 保留已认证历史快照的可验证性。`scripts/audit-localization.ts` 校验目录覆盖与文件摘要。
- `packages/shared/src/localization-catalog.ts`、`packages/shared/src/driver-transliterations.ts`、`packages/shared/src/localization.ts` 和 `apps/web/public/LOCALIZATION-NOTICE.txt` 更新姓名展示与来源说明。`tests/game-rules/localization.spec.ts` 添加新搜索、地区写法及 ID 兼容测试。
- `tests/game-rules/v3-database.spec.ts` 显式固定历史认证版本，以便新版题库发布后仍能验证原答案池。
- 更新本报告、`docs/localization.md`、`docs/maintenance.md`。Vue 组件和 UI 样式没有改动。

| 验证                     | 状态    | 实际结果                                                                                       |
| ------------------------ | ------- | ---------------------------------------------------------------------------------------------- |
| DEV 连接及加密备份       | PASS    | PostgreSQL 18.6，备份 19 表                                                                    |
| DEV 增量试算、提交及重放 | PASS    | 110 条正赛，1170 场历史覆盖，历史校验 0 错误。重放前后 19 表摘要相同                           |
| 官方赛季汇总             | PASS    | 21 场冠军和冠军圈数匹配，已归档两份积分榜                                                      |
| 旧杆位／快照校验         | PASS    | 旧快照 784 人、1,165 场、11 场 Indy，旧快照逐版本摘要一致                                      |
| DEV API 题库与搜索       | PASS    | 新旧三种答案池，卡马拉中英文、平川亮和雷德曼中文                                               |
| `pnpm test`              | PASS    | 509 通过，195 跳过，22.72 秒。首次运行受沙箱回环和符号链接权限影响，放开本地测试执行后复跑通过 |
| 3.0 浏览器回归           | PASS    | 隔离库中的模式 13 组（33.07 秒）、BO3 10 组（29.63 秒），测试集群已关闭                        |
| 独立备份恢复             | NOT_RUN | 需要批准的恢复目标                                                                             |

补充检查中，`pnpm test:database` PASS，1 项通过，5.07 秒。`pnpm test:game-database` FAIL，18 项通过、4 项失败，最终复跑 8.73 秒。旧版答案池断言已按原版本固定，通过后续检查时在实际创建会话处失败。DEV 和现有历史恢复夹具中的会话表均缺少 3.0 所需的 `mode_contract`、`principal_id`、`revision` 中的字段，DEV 已逐列确认三项均缺失。具备 3.0 schema 的独立浏览器夹具已通过模式及 BO3 回归。

`pnpm verify:full --refresh` 最终未通过。格式、类型、Lint、构建、秘密扫描分别 PASS（21.57、27.67、22.55、15.05、213.07 秒）。Full 的单测入口、认证 PostgreSQL、浏览器、跨浏览器与视觉步骤因相应隔离夹具变量缺失退出，这些 Full 子步骤未执行测试体。许可证清单因 pnpm 包索引不可用失败。Windows 发布打包因沙箱的符号链接权限失败，制品检查和生产冒烟 BLOCKED。单测、历史校验与浏览器在本报告记录的独立执行结果适用各自测试范围。

Full 内公开门禁首次因 Git 对象目录只读失败。用私有临时 Git 对象目录复跑 `pnpm publication:check` 后，确认真实索引未被修改，门禁返回 `exact-candidate-owner-review-required` 和 `OWNER_APPROVAL_REQUIRED`。该结果仍为 FAIL，暂停许可事项保留原状态。

待处理项为 13 条英文回退、项目译写的人工复核、带认证数据且 schema 完整的 3.0 夹具验收及实际服务器验收。公开发布所需的现有许可与所有者审批状态仍按仓库门禁处理。早期赛季除了既有全历史校验与 2026 冠军/圈数比对，尚未执行逐车复审。

## 修正的 7 个既有中文名

| 源 ID             | 旧显示                      | 新显示            | 来源                                              |
| ----------------- | --------------------------- | ----------------- | ------------------------------------------------- |
| irwin             | 克里斯·欧文 (赛车手)        | 克里斯·欧文       | [姓名来源](https://www.wikidata.org/wiki/Q515506) |
| miles             | 约翰·迈尔斯（赛车手）       | 约翰·迈尔斯       | [姓名来源](https://www.wikidata.org/wiki/Q172189) |
| pietsch           | 皮亚兹；皮希                | 保罗·皮奇         | [姓名来源](https://www.wikidata.org/wiki/Q60886)  |
| ricardo_rodriguez | 里卡多·罗德里格斯 (赛车手)  | 里卡多·罗德里格斯 | [姓名来源](https://www.wikidata.org/wiki/Q171766) |
| rodriguez         | 佩德罗··罗德里格斯 (赛车手) | 佩德罗·罗德里格斯 | [姓名来源](https://www.wikidata.org/wiki/Q171452) |
| taylor            | 约翰·泰勒 (赛车手)          | 约翰·泰勒         | [姓名来源](https://www.wikidata.org/wiki/Q171774) |
| thompson          | 埃里克·汤普森 (赛车手)      | 埃里克·汤普森     | [姓名来源](https://www.wikidata.org/wiki/Q172439) |

## 13 个仍需身份复核的英文回退

| 源 ID         | 当前英文记录       | 需复核的问题                                                        |
| ------------- | ------------------ | ------------------------------------------------------------------- |
| ader          | Walt Ader          | 既有来源生日与本地历史记录冲突                                      |
| alliot        | Philippe Alliot    | 既有来源生日与本地历史记录冲突                                      |
| bailey        | Julian Bailey      | 既有来源指向非人物实体                                              |
| biondetti     | Clemente Biondetti | 既有来源生日与本地历史记录冲突                                      |
| brooks        | Tony Brooks        | 既有来源指向非人物实体                                              |
| claes         | Johnny Claes       | 既有来源的中文标签误用车队名                                        |
| eaton         | George Eaton       | 既有来源指向非人物实体                                              |
| faulkner      | Walt Faulkner      | 既有来源生日与本地历史记录冲突                                      |
| gardner       | Frank Gardner      | 既有来源生日与本地历史记录冲突                                      |
| hayje         | Boy Lunger         | ID hayje 与记录的 Boy Lunger 不一致，需要独立核对通用赛名和规范全名 |
| marimon       | Onofre Marimón     | 既有来源生日与本地历史记录冲突                                      |
| penske        | Roger Penske       | 既有来源的中文标签误用车队名                                        |
| trevor_taylor | Trevor Taylor      | 既有来源指向非人物实体                                              |

## 新增的 3 个有来源姓名

| 源 ID         | 原英文        | 新显示        | 来源                                                                              |
| ------------- | ------------- | ------------- | --------------------------------------------------------------------------------- |
| ayumu_iwasa   | Ayumu Iwasa   | 岩佐步梦      | [姓名来源](https://superformula.net/sf3/driver/24818/)                            |
| rafael_camara | Rafael Camara | 拉斐尔·卡马拉 | [姓名来源](https://www.ttplus.cn/publish/app/data/2026/11/23/711373/os_news.html) |
| ryo_hirakawa  | Ryo Hirakawa  | 平川亮        | [姓名来源](https://www.as-web.jp/f1/1369380)                                      |

## 新增的 359 个项目译写及读音复核清单

本轮完成 359 个项目译写并建立读音复核清单。逐人源 ID、源姓名及译名的汇编由维护者保留。项目译写及身份核验方法见[汉化维护说明](localization.md)。

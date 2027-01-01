# 生涯轨迹快速游戏（开发中）

首页的生涯轨迹入口指向 `/career`。创建后地址为 `/career/:id`。原浏览器身份或原登录账号可以在这个地址刷新恢复。快速局不计积分，当前未接入每日题、成就和图鉴。

## 本地运行条件

沿用现有快速游戏的身份、来源校验、CSRF 和限流配置。开发数据库需要应用迁移 `0018_career_path`，运行角色需要 [modes-roles.sql.example](../deploy/modes-roles.sql.example) 中的生涯对局权限以及赛事和结果表的指定列读取权限。仅在已授权的开发库应用。需要带有逐场结果和时间线证据的有效 v3 快照。

## 出题与提示

从锁定快照时间线的结果 ID 取正式起步，按赛季和轮次排序。同场同车队只计一次，同场存在多个无法区分的起步车队时排除该轨迹。同队的非连续年份分段显示，效力其他车队后回归会形成新阶段。阶段年份只说明发生过起步，不代表合同年份。

| 难度     | 次数 | 开局                         | 猜错后依次解锁                               |
| -------- | ---- | ---------------------------- | -------------------------------------------- |
| 新手     | 6    | 完整顺序、年份、阶段起步次数 | 国籍、世界冠军数、胜场、姓名首字母、部分姓氏 |
| 普通     | 5    | 完整顺序                     | 参赛年代、世界冠军数和胜场、国籍、姓氏首字母 |
| 历史困难 | 5    | 完整顺序                     | 起步次数、领奖台和胜场、首尾起步年份、国籍   |

新手沿用现代与传奇 60:40 分组。普通沿用至少 20 次起步的门槛。普通和历史困难均要求至少两段。对全部可还原车手比较最终可见线索，排除相同组合。胜负依据车手 ID。未能还原轨迹的合资格车手仍可猜测。

[图标清单](../apps/web/public/career-marks/SOURCES.txt) 记录各文件的来源。按精确 constructor ID 匹配，不沿用继承车队的标志。图片缺失时显示原有缩写。

## 验证

- 构建共享包后运行 `pnpm exec vitest run apps/server/src/game/career.spec.ts apps/web/src/components/game/PathGrid.spec.ts`。
- 在全新、可丢弃的回环 PostgreSQL 库中测试。库名以 `f1_modes_test_career_` 开头。将 `MODES_TEST_DATABASE_URL` 指向该库后运行 `pnpm exec tsx scripts/test-modes-database.ts --prepare-only`。测试以同库受限角色 `f1_modes_test_app` 连接，需为该临时角色配置与测试连接兼容的认证。将 `CAREER_TEST_DATABASE_URL` 指向上述合成测试库，再运行 `pnpm exec vitest run tests/game-rules/career-database.spec.ts`。测试会插入合成比赛并修改合成车手的时间线，不能使用历史认证库。
- 构建服务端后运行 `pnpm exec playwright test tests/e2e/career.spec.ts`。浏览器测试模拟接口，分别核对 390 和 1280 像素宽度、图标加载、键盘操作、提示和恢复。

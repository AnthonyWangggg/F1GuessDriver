# 数据许可与公开范围

源码 [MIT](../LICENSE) 只覆盖 WONTONANTI 有权授权的原创程序、配置表达和文档。数据准确性审计不等于再分发许可；下列来源的条款不会被源码 MIT 替代。此清单是审核建议，尚未得到所有者对最终公开文件范围的批准。

## 来源、署名和变换

| 类别                          | 来源及版本                                                                                                                            | 许可与署名                                                                                                                                                             | 变换与公开边界                                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1DB 历史数据                 | F1DB contributors，固定 v2026.16.0；[发行许可](https://github.com/f1db/f1db/blob/v2026.16.0/LICENSE)                                  | CC BY 4.0；保留 F1DB contributors、来源、版本、[许可链接](https://creativecommons.org/licenses/by/4.0/) 和 [许可原文](licenses/F1DB-v2026.16.0-LICENSE.txt)            | 本项目抽取杆位、映射内部身份、交叉核查、生成统计。可独立确认的 F1DB 内容在遵守署名、变更说明和无背书要求时允许再分发；本轮不公开完整原始库或混合审核结果。                                                        |
| Jolpica API / Ergast 衍生数据 | [API](https://api.jolpi.ca/ergast/f1/)；[数据条款](https://github.com/jolpica/jolpica-f1/blob/main/TERMS.md)，核查版本日期 2025-08-27 | CC BY-NC-SA 4.0；署名 Jolpica/Ergast contributors，保留 [条款](licenses/Jolpica-TERMS-2025-08-27.md) 和 [许可链接](https://creativecommons.org/licenses/by-nc-sa/4.0/) | 分页导入、正式起步资格处理、身份关联、统计和效力阶段派生。非商业与改编同许可要求适用于实际数据复制/改编；不等同于把独立源码强制改为此许可。商业化须先取得适用许可或另用合规来源；仅提供下载脚本不能免除使用条款。 |
| 官方及历史档案                | F1、FIA、IMS、Motor Sport 等，见 data/*/SOURCES.md                                                                                    | 原站条款和版权各自适用；事实链接不是整页、照片、数据库或 PDF 的再分发许可                                                                                              | 本地审核保存事实、URL、身份与日期判断。涉及混合源的数据文件保留本地，尚不纳入 GitHub 候选。                                                                                                                       |
| 38 个国旗 SVG                 | lipis/flag-icons；revision 086f7e97d657358203916dbe84f61c2bccaa81eb                                                                   | Panayiotis Lipiridis，独立 MIT，apps/web/public/flags/LICENSE.txt；逐文件 SHA256 在 data/ui/flag-sources.json                                                          | 使用原 SVG，无官方车队 Logo、照片或专有字体；生产包保留国旗许可证，项目 MIT 不替代素材许可。                                                                                                                      |

## 逐文件分类

R21 整改候选使用固定发行 [F1DB v2026.21.0](https://github.com/f1db/f1db/releases/tag/v2026.21.0)，Git commit 为 `9dbbb9f67dc5fa3d499061efb56d24aa4f1e261d`。R17–R21 的赛事分类、发车和积分源于该发行的 YAML，署名 F1DB contributors，遵守 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 并保留[该发行许可证原文](https://github.com/f1db/f1db/blob/v2026.21.0/LICENSE)。变换包括内部车手及车队身份映射、比赛状态标准化、正式起步和游戏统计派生。公开范围为游戏中按需返回的车手显示与搜索、统计、猜测反馈以及终局车队阶段。原始分类库、审核文件和备份保留私有。F1DB 许可的范围以许可方可授予的权利为限。

授予杆位来自英语维基百科贡献者的五个固定条目，采用逐站获授车手事实，保留[条目与署名链接](../apps/web/public/sources.html)。[Wikimedia 使用条款](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use)及 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)适用于原文的相应权利。候选输入未复制文章文字、图表或图片。FIA 拉斯维加斯报道为事实交叉核验出处。两个来源分别记录其权利范围，历史 Jolpica 数据仍受非商业和相应改编许可条件约束。

完整的路径、内容摘要、来源和理由见 [data-publication.json](licenses/data-publication.json)。`original-config` 表示本项目独立编写的配置/选取表达，不宣称对第三方姓名、事实、标识或商标拥有独占权；`attributed-resource` 表示保留出处的素材/说明。两者仍需所有者确认最终文件清单。`local-only` 不进入公开候选或生产服务包。

| 本地文件类别                                                                      | 本轮处理与原因                                                                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| reports/pole-audit/audit.json                                                     | 完整杆位审核与跨来源事实汇编；大规模混合数据库内容，保持本地。                                                     |
| data/reviews/race-results.json、manual-results.json                               | 历史成绩修正、共享驾驶和多来源记录；保持本地，不擅自认定所有档案条款兼容。                                         |
| data/poles/race-reviews.json、identity-reviews.json、reference-checks.json        | 跨来源身份、日期和逐场判断；保持本地，等待文件级授权审核。                                                         |
| data/mappings/f1db-drivers.json、data/reference-checks.json                       | 身份对照和 Jolpica/档案参考统计；保持本地。                                                                        |
| tests/fixtures/pole-history.json、tests/historical-data/fixtures/1951-france.json | F1DB/Jolpica 真实样本；保留本地，不能将真实来源夹具重新标为 MIT。                                                  |
| data/game 两个 JSON、中文种子、constructor 策略、security 精确例外                | 小规模人工选取/原创工程配置；仅配置表达在自有 MIT 范围内，源标识和事实保留来源，不含整个来源表。候选待所有者审核。 |
| reports/pole-audit/legacy-baseline.json                                           | 原创完整性摘要与行数；不含逐车手/逐比赛数据，可以用于只读校验；不得当作原始数据库授权。                            |
| 职业生涯时间线、driver_stats 与游戏会话                                           | 存在私有 PostgreSQL，不导出到候选。时间线是实际记录派生，遵守相应来源条件；Cookie/owner 凭据不得公开。             |

本轮没有删除任何本地报告、历史审核或测试夹具，也没有改写有效统计快照。F1、Formula 1、车队等商标权利不由任何本项目许可证授予。

## 公开克隆后的重建

公开候选包含源码、Migration、锁文件、来源说明、许可及原创运行配置，但不包含完整历史数据库。`pnpm install --frozen-lockfile`、类型检查和构建不依赖被排除的历史事实文件。完整本地历史测试/审计需要上述私有证据，不能宣称裸公开克隆已包含完整重建输入。

1. 阅读所有来源条款，确认非商业用途或取得对应授权；需要商业用途时先联系数据权利人。
2. 从有权持有者取得与 data-publication.json 摘要一致的审核输入，保持本地；执行 `pnpm data:check-inputs`。不通过自动下载未经审核材料来规避授权。
3. 按 docs/P1-database.md 和审核文档取得固定版本源数据，迁移到独立数据库并导入。当前 API 可变，不能保证重新下载即可重现旧 valid 快照；精确恢复应使用管理员合法持有、加密保存的已验证备份，在独立恢复库先验证。
4. 执行历史测试、审计、快照与旧版摘要校验。缺失证据不得跳过断言、默认批准或填零；数据库备份及会话凭据始终留在私有存储。

生产 HTTP 包只需运行配置、Migration、摘要和许可证，不携带混合历史审计 JSON。维护导入/审核需锁定版本的源码工具及另外取得许可的本地源数据包。公开源码并不解决上线数据服务的非商业授权问题。

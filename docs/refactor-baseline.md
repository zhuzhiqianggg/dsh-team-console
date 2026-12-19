# Refactor Baseline — Team Console

日期：2026-12-19  
插件：`@local/dsh-team-console@0.10.41`  
Host：`0.10.41`  
UI：`?v=0.9.1-t291`

## 1. 基线结果

| 项目 | 命令 | 结果 |
|---|---|---|
| 单测 | `npm test` | **249 pass / 0 fail** |
| 总校验 | `node scripts/verify.mjs` | **全部通过**（test/check/audit/bridge/build-client check） |
| Client build | `npm run check:client` | `client.js is up to date` |
| 数据目录 | `%USERPROFILE%\.dsh\data\team-console` | layoutVersion 2 |

重构前后以以上四项作为硬门槛；任一项失败即不得合批。

## 2. 页面与行为锚点（行为不变）

| 页面 | 关键操作 | 证据 |
|---|---|---|
| 项目 | 新建（正常/非法目录）、卡片状态/任务数/blocked、列表筛选 | final55；ops-matrix #1-3 |
| 项目详情 | 概览/计划/看板/成员/对话/时间线/设置切换 | final84/85；ops-matrix #4 |
| 运行 | staged 批准、paused 恢复、running 暂停、stop；清理工作区 | ops-matrix #5-7 |
| 计划 | Markdown 编辑、预览、保存、version badge 自增/重开 | final84/report |
| 时间线 | 事件渲染、`Elapsed — (no events)`、`Blocked 0 items`、回放 | final93；t290 |
| 看板 | DAG/任务/证据包/blocked 恢复/清空态 | ops-matrix #6-10；t220 |
| 团队 | 空白/模板新建、树选择、队长/sharedPrompt/sharedNotes | ops-matrix #11-13 |
| 成员 | 添加空/模板、空 prompt 报错、五页签保存、删除/改名/启停 | ops-matrix #14-19；t258 |
| 对话 | 项目会话成员列表、点击入 chat、未读 | t228 |
| 数据 | 导出、CSV 四类、单价/预算读、导入失败不落盘、clearSample | ops-matrix #20-22；t51/t204 |
| 顶栏 | attention 四组、⌘K 六项、主题、语言、导航 | t226/t229/t261/t290 |
| 窄屏 | 390 双选择器、页签、成员保存 | final93；t290 |

## 3. 已知基线状态

- 单测/verify/client 全绿；无已知测试失败。
- `data.resetAll/data.reset` 在 remote 故意不提供；恢复/重置由导出导入 + 临时 dataDir 覆盖。
- 游戏 `_game-test` 单命制通过；无 LIVES HUD（如产品要求多命另立）。
- 历史页 final55/83/84/85/86–93 与 `ops-matrix.md` 为验收证据；重构后需复跑对应锚点。

## 4. 每批重构回归协议

1. `npm test`
2. `node scripts/verify.mjs`
3. `npm run check:client`
4. 关键页面点击：项目概览/计划/看板/时间线、团队配置/成员保存、数据导出、attention/⌘K/主题、390 成员保存
5. 断言 console error/exception = 0；任何锚点退化即 fail，回滚该批。

## 5. 版本对照

- 基线 package：0.10.41
- 基线 UI：t291
- 重构批次的版本号/UI 必须写入 changelog 与本文件附录；不得以“局部通过”替代本基线四项。

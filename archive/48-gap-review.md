# 48 · 功能与前端缺口复查（2026-12-17 01:0x）

> 方法：读 `prototype/assets/*` 路由与文案 + `plugin/index.js` 注册表 + `audit-bridge` 输出 + 现有截图。
> 结论先行：**功能面基本齐了，问题集中在"入口与叙事"** —— 三个全局视图藏在弹窗/二级页里，用户找不到；
> 还有少量"原型残留文案"会在 remote 模式误导。

## 一、P0（影响"能不能找到/会不会误解"）

| # | 问题 | 证据 | 建议 |
|---|---|---|---|
| P0-1 | **活动/用量/需求没有一级入口**：活动面板只在状态条按钮里弹窗；用量在「数据与设置」里；需求看板在团队页里 | `app.js` 只有 teams/team/chat/roles/data 五个路由 | 新增 3 个一级路由 + 侧栏入口：`#/activity`（全局 agent 活动）、`#/usage`（用量与成本）、`#/demand`（需求看板） |
| P0-2 | **原型残留文案**：`views-team.js:813` 仍写"本原型不调用 subagents.startActivation，sessionId 为占位" | remote 下会让人以为 sessionId 是假的 | remote 模式删除该段；local 模式保留 |
| P0-3 | **错误页/空态仍提 localStorage** | `app.js` 错误页文案、`views-data.js` 副标题 | remote 模式改成 Host 表述；local 保留 |
| P0-4 | **时间线没有独立 tab**：`TABS` 8 项里没有时间线，事件只能从回放弹窗看 | `views-team.js:11-20` | 运行页内加「时间线 / 回放」二级切换，或新增 tab |

## 二、P1（体验与效率）

| # | 问题 | 建议 |
|---|---|---|
| P1-1 | 已安装角色在角色库里不能直接跳编辑 | 卡片「已安装」改为「查看/编辑」，跳 `#/roles/:id` |
| P1-2 | 模板库入口只在团队列表工具栏，新建团队时看不到 | 「新建团队」下拉里加「从模板新建」 |
| P1-3 | CSV 导出用 `prompt()` 选数据集 | 改成下拉菜单（团队/成员/运行/审计） |
| P1-4 | 回放不能只看错误/关键事件 | 加筛选 chips：全部 / 错误 / 任务状态 / 目标 |
| P1-5 | 成员列表与树各自请求 `agents.live` | 统一 3s 缓存（已有 `liveAgents`），确认树/列表/面板共用 |
| P1-6 | `members.list` / `roles.list` / `projects.list` 已注册但 UI 未用 | 列表页改用它们，减少 `teams.get` 全量传输 |

## 三、P2（打磨）

- i18n 仅覆盖导航/标题，页面内文案仍是中文（未翻译就标注）；
- 浅色主题对比度未逐页审计（状态色/边框）；
- `<700` 活动面板与聊天页的实际渲染未验证；
- 键盘可达性：⌘K/Esc 有，`g+t/g+c/g+d` 未实现；
- 空态文案统一按「原因 + 下一步」。

## 四、功能面（Host）复查

`audit-bridge` 显示 UI 调用的方法 Host 全有（MISSING 0）。仍缺真实能力的只有：

1. approval「成员回问」通道（宿主 answerer 未接管）→ 界面 `unsupported`；
2. 成员完整 transcript（宿主内部）→ 只留 `chat.jsonl`；
3. token 依赖 `result.usage`（多为空）→ `available:false`；
4. 成本需要 `settings/pricing.json`。

这 4 项**不该假装**，界面继续显示"未接通 + 原因"。

## 五、执行建议

1. P0 四项一次做完（ui 一单）；
2. P1 前四项一单（ui），后两项（共用缓存/换接口）并入；
3. P2 按时间挑做；
4. 每单完成后跑 `node scripts/verify.mjs` + `audit-bridge`，再让 qa 截新路由的图。
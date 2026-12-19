# t248 内置团队 + 视觉验收

> Host 0.10.38 / UI `?v=0.9.1-t248`

## 结论

**必须修，不能交付。** API 内置团队与运行链路通过；UI 丢失「内置」badge/category，且内置团队 id 路由未选中。

## 通过

- `teams.list`：6 个 `builtin:true`
  - 通用 4、运维 6、量化炒股 6、自媒体 7、一人公司 7、软件研发 13；成员数与分类模板一致。
- 内置「通用」建项目 `ws1_3ef306f3ee63` → run `r_mxtmzken38fa7e` running：
  - `teamSharedPrompt` 正确
  - 4 名成员均有 profile
  - 队长「翻译」isLeader=true
  - systemPromptPreview 含「【团队公共上下文】」
- `<900` 窄屏：出现团队选择器（13 项）+ 筛选 select，左树收成选择器。
- 视觉截图：`final68/teams-wide.png`、`teams-narrow.png`。

## 仍红

1. **UI 不显示「内置」标识（high）**
   团队树实际显示：

   ```text
   通用 / 4 成员 · 0 项目 · 队长 翻译
   ```

   meta 末尾为「自定义」，无「内置」badge。`views-teams.js:595` 的条件是 `team.builtin`，但 UI snapshot.teams 没有 builtin/category（API teams.list 有 builtin=true/category=general），导致 badge 丢失、分类回落 category null。

2. **内置团队 id 路由未选中**
   `#/teams/t_d50dbfb6` 最终 hash 变为 `#/teams`，没有按 id 选中内置团队；只能从列表/窄屏选择器切换。需确认内置团队路由/选中状态。

## 未验证

- 删除内置团队后刷新不重生（避免破坏最终 6 个内置资产，未实测）。
- 会话/看板/证据/attention 回归未跑。

## 截图

- `screenshots-e2e/final68/teams-wide.png`
- `screenshots-e2e/final68/teams-narrow.png`

---

## t249 复测

### 部分通过

- `#/teams/t_d50dbfb6` hash 保持并选中内置团队，不再回列表。
- 成员工具数已显示（翻译 7 工具、会议纪要 5 工具等），profile.tools 兼容生效。

### 仍红

- **内置 badge 仍为 0 次**；内置 6 队（通用/运维/量化炒股/自媒体/一人公司/软件研发）meta 全部仍是：

```text
4 成员 · 1 项目 · 自定义
```

没有「内置」badge，分类仍是「自定义」；UI 中「自定义」出现 13 次。

说明 `console.snapshot.teams` 仍未带 builtin/category，或 views-teams 的 team.builtin 仍为 undefined；Host API `teams.list` 的 builtin/category 没进入 UI snapshot。

截图：`final69/team-builtin.png`。

### 结论

**仍必须修，不能交付。** 路由已修，但内置 badge/category 在 UI 仍丢失。

---

## t250 复测

### 通过

- 内置 6 队均显示「内置」badge（UI 中「内置」出现 6 次）。
- `#/teams/t_d50dbfb6` hash 保持并选中通用团队。
- 内置团队建项目/共享上下文此前通过；窄屏选择器此前通过。

### 仍红

**内置分类仍是英文**：通用显示 `general`、运维 `ops`、量化炒股 `quant`、自媒体 `media`、一人公司 `solo-company`、软件研发 `software`；任务要求中文分类（软件研发/一人公司/自媒体/量化炒股/运维/通用）。

`views-teams.js:596` 直接输出 `team.category`，需要 UI 做英文→中文映射（或 Host 统一返回中文）。

截图：`final70/team-builtin.png`。

### 结论

**仍必须修，不能交付。** badge 已通，但分类未中文化。

---

## t251 复测

### 通过

- 内置 6 队 badge「内置」=6。
- 分类已中文化：软件研发 / 一人公司 / 自媒体 / 量化炒股 / 运维 / 通用；页面中英文 id（general/ops/quant/media/solo-company/software）出现 0 次。
- `#/teams/t_d50dbfb6` hash 保持并选中。
- 建项目/共享上下文、窄屏此前通过。

截图：`final71/categories.png`。

### 结论

**通过（内置团队 + 中文分类 + 深链 + 运行链路）。**

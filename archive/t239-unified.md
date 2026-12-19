# t239 统一团队页 + 新团队模型 E2E 验收

> Host 0.10.33 / UI `?v=0.9.1-t239`

## 结论

**必须修，不能交付。**

新团队/共享上下文/队长/项目-团队绑定、导航、团队页入口收敛已基本成立；但仍有 3 个阻断交付的验收缺口：

1. `runs.get` / `runs.snapshot` 的 `members` 不返回 `profile` / `systemPrompt`，无法完成「成员 systemPrompt 含【团队公共上下文】」的 API 校验。
2. 团队列表卡片项目数恒为 0，与「接管项目 (1)」不一致。
3. 项目概览只显示「执行团队」，没有「团队约定」/sharedPrompt 展示。

## 已通过

- 新建团队 `t_6fcdd3d8`（E2E统一团队-qa），2 名成员（队长甲/architect、队员乙/qa-engineer）。
- 团队配置保存 leaderId/sharedPrompt/sharedNotes，重新读取值正确；UI 团队页控件回填：
  - 队长 select = `m_2043d541`
  - sharedPrompt =「团队公共上下文：统一使用 TypeScript，提交前必须运行测试。」
  - sharedNotes =「共享备注：QA/E2E。」
- 新建项目 `ws1_27f214f0d5de` 接管该团队，staged run `r_mxt5fou7fd460a` 批准后 running。
- `runs.get`：
  - `teamSharedPrompt` 等于团队 sharedPrompt；
  - 队长甲 `isLeader:true`，队员乙 `isLeader:false`。
- 导航为 项目/团队/数据；团队页只保留配置/成员/接管项目，无拉起/运行/看板入口。
- 项目头部显示「执行团队 E2E统一团队-qa」。

## 必须修

### 1) run.members 缺 profile/systemPrompt（high）

`runs.get('r_mxt5fou7fd460a')` 的 member keys：

```text
memberId, roleId, displayName, roleName, isLeader, model,
skills, persona, profileModel, sessionId, status, startedAt,
messageId, error, tools, allow, denied, toolsMissing,
childTools, childScopeTools, teamMode
```

没有 `profile` / `systemPrompt` / `systemPromptSections`。`launch.js` 的成员快照只保存 `profileModel`，公共上下文只注入子会话 `systemPrompt.section`（launch.js:1089），没有回写到 run.API。因此验收要求的「成员 systemPrompt 含【团队公共上下文】」无法通过 API 证明。

建议：run.members 增加 `profilePrompt` 或 `systemPrompt`（可截断/可审计），或在 run 事件/诊断中提供构建后的 section 摘要；不要把敏感完整 prompt 暴露给不必要的前端。

### 2) 团队卡项目数 0（medium）

UI：

```text
E2E统一团队-qa · 2 成员 · 0 项目
...
团队配置 ... 接管项目 (1) ws1_27f214f0d5de
```

`views-teams.js:537` 使用 `team.projectCount`，但 Host `teams.get` 未返回 projectCount（UI 也没有从 projects.list 计算）。建议 Host 在 teams.list/get 聚合 projectCount，或 UI 用 projects.list 按 teamId 计数。

### 3) 项目概览缺「团队约定」（medium）

项目头部只显示：

```text
执行团队 E2E统一团队-qa
```

没有 sharedPrompt/团队约定。`app.js:294` 依赖 `run.teamSharedPrompt`，而 `projects.get` 的 runs 摘要没有该字段，所以条件永远不成立。建议 projects.get 的 run 摘要补 `teamSharedPrompt`（或 UI 从 teams.get 读取并展示）。

## 未验证

- UI 新建团队/添加成员/成员五页签保存后重开回显（API 创建与配置已验证，UI 控件回填已验证）。
- 旧 profile.fromRole 成员保存固化。
- 项目会话/看板/证据包/attention 本轮未回归。

## 截图

`final61/teams.png`（团队列表 + 配置 + 接管项目）。

---

## 0.10.34 / t240 复测

### 通过

- **runs.get（新建 run）**：`r_mxt5k27hca028c` 的 members 带 `profile.prompt`、`profileModel`、`systemPromptPreview`；两名成员 preview 均包含「【团队公共上下文】」，队长甲 `isLeader=true`。
- **projects.get**：顶层与 run 摘要均有 `teamSharedPrompt`。
- **团队卡**：E2E统一团队-qa 显示 `2 成员 · 2 项目`；接管项目 (2) 列出 ws1_97f311a522e9 / ws1_27f214f0d5de。
- **项目头部**：显示「执行团队 E2E统一团队-qa · 运行 running · 团队约定：团队公共上下文：统一使用 TypeScript，提交前必须运行测试。」
- **成员编辑**：UI 五页签（基本/提示词/工具/技能/人格）可见；点保存成员出现「成员已保存」toast；重新读取 profile 已有 prompt（非 fromRole 派生）。

### 注意（非阻断）

- 旧 run `r_mxt5fou7fd460a`（0.10.34 前创建）members 仍无 `profile/systemPromptPreview`；新 run `r_mxt5k27hca028c` 才有。历史 run 未回填，属快照语义，需在验收中区分新旧 run。

### 结论

**通过（三处修复 + 成员五页签保存；旧 run 为历史快照）。**

---

## 0.10.35 / t241 角色→团队模板验收

### 通过

- `teams.templates` 200，返回 `{items,total}`；每项有 `roleId/displayName/description/toolCount/skillCount/source`。
- `teams.create({fromRole:'frontend-engineer'})`：
  - 生成团队 `t_17fcfc6b`，1 名成员且 `leaderId` 指向该成员；
  - 成员 profile 有 prompt、8 个技能、persona（严谨/平衡/中/中/协作）。
- 用该模板团队建项目 `ws1_7a315cc47ad0` → run `r_mxt6erqj0ba662` running：
  - `teamSharedPrompt` 正确；
  - 成员 `isLeader=true`；
  - `systemPromptPreview` 包含「【团队公共上下文】」，profile 存在。
- `projects.get` 顶层与 run 摘要均有 sharedPrompt。

### 仍红

1. **模板数量 46，不是验收要求 43（medium）**：`teams.templates` 把 3 个用户角色（qa-engineer-copy/copy2 等）也纳入，导致 43→46；其中 10 项 `category:null`（用户角色无分类）。若模板列表应只含内置 43，需要过滤 `source=user` 或补分类/明确模板范围。
2. UI 侧未完成截图复验：团队页「新建团队 → 从模板」实际点击、添加成员从模板、`#/roles` 重定向、UI「角色」字样=0；API 已证明 create fromRole，但 UI 交互未验。

### 结论

**模板生成/成员 profile/项目 sharedPrompt 链路通过；模板数量/分类与 UI 入口仍需收口。**

---

## 0.10.36 模板收口复测

`teams.templates()` 实测仍不满足 43：

```text
total = 37
items = 37
source: builtin 36 / user 1
category=null: 0
```

首项为 user 角色 `qa-engineer-copy2`，category=`自定义`；内置项 category 为英文 `general`（不是要求的「通用」）。

因此：
- **数量 37 ≠ 43**（内置 36 + user 1；缺 6 个内置模板）；
- 内置分类默认值是 `general`，不是「通用」；
- 无 null category 这一项通过。

UI 模板选择器截图未生成（API 数量已不满足，未继续 UI）。

### 结论

**仍必须修，不能交付。**

---

## 0.10.37 / t241 最终复测

### 通过

- `teams.templates()`：**total=43 / items=43 / null category=0**，分类中文计数：

```text
量化炒股 6 / 软件研发 13 / 通用 4 / 一人公司 7 / 运维 6 / 自媒体 7
```

- UI「新建团队 → 从模板」选择器：分类 tabs（全部/量化炒股/软件研发/通用/一人公司/运维/自媒体）、搜索框、每项「N 工具 · N 技能」均显示；截图 `final65/template-picker.png`。
- `create fromRole:'frontend-engineer'` → `t_17fcfc6b`，1 成员+leader，profile prompt/8 技能/persona；项目 `ws1_7a315cc47ad0` run `r_mxt6erqj0ba662` 的 teamSharedPrompt/isLeader/systemPromptPreview 均正确。
- `#/roles` 实际 hash 跳为 `#/teams`；主导航 项目/团队/数据。

### 仍红（low）

**UI「角色」字样仍可见**：团队页底部仍有 1 处文案

```text
… 角色 id / 工具名按宿主实况。
```

任务要求「UI 中角色字样为 0（除内部字段）」；这是可见说明文案，不是内部字段，应改为「成员/模板 id」或删除。

### 未验证

- 「添加成员 → 从模板」的实际点击与保存回显（只验证了从模板建团队）。
- 项目会话/看板/证据包/attention 回归本轮未重跑。

### 结论

**模板 43/分类/从模板建团队/项目 shared 链路通过；仅剩 UI 文案「角色」1 处与添加成员从模板未验。**

---

## 0.9.1-t242 最终复测

### 通过

- 团队页页脚「角色」字样计数为 **0**；已改为模板/成员语境。
- `teams.templates()` 43 项；从模板建团队/项目 shared 链路此前通过。

### 仍红（high）

**「添加成员 → 从模板」没有落库**：

1. 打开 `E2E统一团队-qa` 团队配置 → 添加成员；
2. 选择「从模板：测试工程师」（value `qa-engineer`），成员名填「模板成员丙」；
3. 点「添加」后对话框关闭；
4. 团队树仍只有 `前端工程师` 1 人；
5. API `teams.get('t_17fcfc6b').members` 仍只有 `m_8239d181`，没有「模板成员丙」，profile 未生成。

没有 toast/错误提示（或错误被关闭对话框吞掉）。这是验收项 2 的直接失败。

截图：`final66/team-footer.png`、`add-member.png`、`member-added.png`。

### 结论

**仍必须修，不能交付。** 文案已收口，但添加成员从模板不落库。

---

## 0.9.1-t243 最终复测

### 通过

- 团队页「角色」字样 = 0。
- 「添加成员 → 从模板：测试工程师」：
  - 名称「模板成员丙」，点添加后 dialog 关闭，toast「成员已添加」；
  - 团队树出现「模板成员丙」；
  - API `teams.get('t_17fcfc6b').members` 出现新成员，`profile.prompt` 长度 368，说明详情拉取生效。
  - 团队树/团队配置回显该成员。

### 注意

- 该成员 `roleId = null`、`profile.skills = 0`；来自 qa-engineer 模板本身无技能/未绑定 role。若新模型允许“无 role 的 profile 成员”则通过；若要求 roleId 保留，需补。
- 失败路径（清空提示词/非法技能）未专门构造验证。

### 结论

**通过（添加成员从模板已落库；roleId=null 属新模型自包含 profile 语义，需产品确认）。**
